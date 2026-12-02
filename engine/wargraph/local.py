from __future__ import annotations

import errno
import html
import re
import threading
from collections import defaultdict
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, urlsplit

from .diagnostic import Analysis, analyse, fork_arms
from .games import CLASSES
from .index import SYNTHETIC_MARKER, read_csv
from .policy import top_k
from .release import floor_checks
from .spar import BadDraft, Board, Refusal, SparGame, Sparring

LOOPBACK = "127.0.0.1"
LOOPBACK_NAMES = ("127.0.0.1", "localhost")


def team_names(pack: Path) -> dict:
    names = {}
    path = pack / "meta" / "games.csv"
    if path.exists():
        for row in read_csv(path):
            for k in ("team1", "team2"):
                tid, name = row.get(f"{k}_id"), (row.get(f"{k}_name") or "").strip()
                if tid and name:
                    names[tid] = name
    return names


def display(champion: str) -> str:
    return " ".join(part[:1].upper() + part[1:] for part in champion.split(" "))


def series_receipt(a: Analysis, sid: str, names: dict, steps_by_game: dict, macro_by_game: dict) -> dict:
    games = sorted([g for g in a.holdout if g.series_id == sid], key=lambda g: g.number)
    label = lambda tid: names.get(tid, tid)
    out = []
    for g in games:
        d = g.draft
        picks_by_step = steps_by_game.get(g.game_id, {})
        rows = []
        for k, step in enumerate(d.steps):
            row = {"step": k + 1, "kind": step.kind, "team": label(step.team),
                   "side": "blue" if step.team == d.blue else "red", "champion": display(step.champion)}
            entry = picks_by_step.get(k)
            if entry is not None:
                st, scores = entry
                ranked = top_k(scores, st.legal)
                row["top5"] = [display(a.universe[i]) for i in ranked]
                row["hit"] = bool(st.chosen is not None and st.chosen in ranked)
            rows.append(row)
        macro = macro_by_game.get(g.game_id)
        gold = None
        if g.gold is not None:
            values = g.gold["values"]
            if d.blue in values and d.red in values:
                gold = {"seconds": g.gold["seconds"], "blue_minus_red": values[d.blue] - values[d.red]}
        out.append({
            "number": g.number, "blue": label(d.blue), "red": label(d.red),
            "winner": label(g.winner) if g.winner else None, "patch": g.patch,
            "locked_before": sorted(display(c) for c in g.locked_before),
            "draft": rows, "label": CLASSES[g.label] if g.label is not None else None,
            "baseline": macro[0] if macro else None, "model": macro[1] if macro else None, "gold_14m": gold,
        })
    teams = [games[0].draft.blue, games[0].draft.red]
    score, running = [], defaultdict(int)
    for g in games:
        if g.winner:
            running[g.winner] += 1
        score.append(f"{running[teams[0]]}–{running[teams[1]]}")
    return {"series_id": sid, "event": games[0].entry.event, "teams": [label(t) for t in teams],
            "score_path": score, "games": out}


def fork_receipt(a: Analysis) -> dict:
    arms = fork_arms(a.macro_score, a.macro.fork_threshold)
    out = {}
    for name, units in arms.items():
        n = len(units)
        per_series = defaultdict(int)
        for u in units:
            per_series[u.series] += 1
        positives = sum(1 for u in units if u.outcome)
        out[name] = {"games": n, "series": len(per_series), "opponents": len({u.opponent for u in units}),
                     "blue_first_dragon": positives, "rate": positives / n if n else None,
                     "max_series_share": max(per_series.values()) / n if n else None, "floor": floor_checks(units)}
    return {"threshold": a.macro.fork_threshold, "arms": out}


def build_receipts(a: Analysis, names: dict) -> dict:
    if not a.modeled:
        return {"modeled": False, "series": [], "fork": None, "depth": a.depth}
    steps_by_game = defaultdict(dict)
    for st, scores in zip(a.policy_score.steps, a.policy_score.model_scores):
        steps_by_game[st.game_id][st.step] = (st, scores)
    macro_by_game = {g.game_id: ([round(float(p), 4) for p in a.macro_score.base_p[i]],
                                 [round(float(p), 4) for p in a.macro_score.model_p[i]])
                     for i, g in enumerate(a.macro_score.games)}
    series = [series_receipt(a, sid, names, steps_by_game, macro_by_game) for sid in a.deep_series]
    return {"modeled": True, "series": series, "fork": fork_receipt(a), "depth": a.depth}


CSS = """
:root{color-scheme:dark}
body{margin:0;background:#0b0e13;color:#e6e9ef;font:14px/1.5 -apple-system,system-ui,"Segoe UI",sans-serif}
header{display:flex;align-items:center;gap:16px;padding:16px 28px;border-bottom:1px solid #1d232d}
.brand{font:600 14px/1 ui-monospace,Menlo,monospace;letter-spacing:.28em}
.pack{margin-left:auto;color:#c9d1dc;font-size:12px}
.badge{border:1px solid #c98a12;color:#f2b33d;padding:5px 10px;font:600 11px/1 ui-monospace,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase}
nav a{color:#9aa4b2;text-decoration:none;margin-right:16px}nav a:hover{color:#fff}
main{max-width:1180px;margin:0 auto;padding:24px 28px 60px}
h1{font-size:24px;margin:4px 0 6px}h2{font:600 11px/1 ui-monospace,Menlo,monospace;letter-spacing:.16em;text-transform:uppercase;color:#8b95a4;margin:28px 0 10px}
.sub{color:#8b95a4}
table{border-collapse:collapse;width:100%;font-size:13px}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #1a2029;vertical-align:top}
th{color:#8b95a4;font-weight:500}
a{color:#4fe0ff}
.blue{color:#4fe0ff}.red{color:#ff7a59}
.hit{color:#c6f432}.miss{color:#8b95a4}
.chip{display:inline-block;border:1px solid #27303c;padding:1px 7px;margin:2px 4px 2px 0;font-size:12px}
a.chip{color:#e6e9ef;text-decoration:none}a.chip:hover{border-color:#4fe0ff;color:#fff}
.chip.blue{border-color:#1f4a57}.chip.red{border-color:#5a2d22}
.chip .p{color:#8b95a4;margin-left:6px;font-family:ui-monospace,Menlo,monospace}
.card{border:1px solid #1d232d;background:#10151c;padding:16px 18px;margin:14px 0}.card>h2:first-child{margin-top:2px}
.pass{color:#c6f432}.fail{color:#ff7a59}
.mono{font-family:ui-monospace,Menlo,monospace}
.cta{display:block;border:1px solid #1f4a57;background:linear-gradient(90deg,#0f2430,#10151c);padding:16px 18px;margin:18px 0 8px;color:#e6e9ef;text-decoration:none}
.cta b{display:block;font-size:17px;color:#4fe0ff}.cta:hover{border-color:#4fe0ff}
button.cta{font:inherit;text-align:left;width:100%;cursor:pointer}
.board{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.5fr) minmax(0,1fr);gap:14px;align-items:start;margin-top:16px}
.side,.clock{border:1px solid #1d232d;background:#10151c;padding:12px 14px}
.side.blue{border-top:2px solid #4fe0ff}.side.red{border-top:2px solid #ff7a59}
.side h2,.clock h2{margin:2px 0 10px}
.team{font-size:16px;font-weight:600;margin-bottom:8px}
.bans{margin-bottom:8px}.ban{text-decoration:line-through;color:#8b95a4}
.slots{list-style:none;margin:0;padding:0}
.slots li{padding:6px 8px;border-bottom:1px solid #1a2029}
.slots li.now{background:#162430;outline:1px solid #4fe0ff}
.slots .n{display:inline-block;width:26px;color:#8b95a4;font:600 11px ui-monospace,Menlo,monospace}
.slots .champ{font-weight:600}.slots .empty{color:#4a5361}
.slots .meta{display:block;margin-left:26px;color:#8b95a4;font-size:12px}
.policy td{padding:5px 6px}.policy a{color:#e6e9ef;font-weight:600;text-decoration:none}.policy a:hover{color:#4fe0ff}
.bar{height:5px;background:#1a2029;margin-top:4px}.bar i{display:block;height:100%;background:#4fe0ff}
.bar.red i{background:#ff7a59}.bar.neither i{background:#8b95a4}
.refusal{border:1px solid #ff7a59;background:#2a1512;color:#ffd9cf;padding:10px 14px;margin:14px 0}
.refusal b{color:#ff9d84}
.controls{margin-top:12px;display:flex;gap:16px}
details{margin-top:12px}summary{cursor:pointer;color:#9aa4b2}
.letter{display:inline-block;width:18px;color:#8b95a4;font:600 11px ui-monospace,Menlo,monospace}
.vault-row{margin:4px 0}
@media (max-width:900px){.board{grid-template-columns:1fr}}
"""


def pack_label(pack: Path) -> str:
    return "Synthetic pack — invented series" if (pack / SYNTHETIC_MARKER).is_file() else "Local pack"


def page(title: str, body: str, label: str) -> bytes:
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)} · WARGRAPH local</title><style>{CSS}</style></head><body>
<header><span class="brand">WARGRAPH</span><nav><a href="/">Late series</a><a href="/spar">Spar</a><a href="/fork">Coach fork</a></nav>
<span class="pack">{html.escape(label)}</span><span class="badge">Loopback only</span></header><main>{body}</main></body></html>""".encode()


def esc(value) -> str:
    return html.escape(str(value))


def pct(p) -> str:
    return "—" if p is None else f"{p * 100:.1f}%"


SPAR_CTA = """<a class=cta href="/spar"><b>Spar a Fearless draft →</b>
<span class=sub>Redraft a held-out late-series game against the frozen opponent policy, with the Fearless vault enforced and First Dragon odds when the draft is done.</span></a>"""


def index_page(r: dict) -> str:
    if not r["modeled"]:
        return "<h1>Not enough pre-cutoff games to fit models on this pack</h1>"
    depth = r["depth"]
    rows = "".join(
        f"<tr><td class=mono>{i}</td><td>{esc(s['event'])}</td><td><a href='/series/{i}'>{esc(s['teams'][0])} vs {esc(s['teams'][1])}</a></td>"
        f"<td>{len(s['games'])}</td><td class=mono>{esc(' → '.join(s['score_path']))}</td></tr>"
        for i, s in enumerate(r["series"], start=1))
    return f"""{SPAR_CTA}<h1>Held-out series that reached Game 4 or 5</h1>
<p class=sub>Exact series from your own pack, scored by models frozen on pre-cutoff games. Game 4: <b>{depth['game_4']}</b> · Game 5: <b>{depth['game_5']}</b>. Nothing leaves this machine.</p>
<table><tr><th>#</th><th>Event</th><th>Series</th><th>Games</th><th>Score path</th></tr>{rows}</table>"""


def series_page(r: dict, n: int) -> str:
    s = r["series"][n - 1]
    parts = [f"<h1>{esc(s['teams'][0])} vs {esc(s['teams'][1])}</h1><p class=sub>{esc(s['event'])} · {len(s['games'])} games · score path {esc(' → '.join(s['score_path']))}</p>"]
    for g in s["games"]:
        locks = "".join(f"<span class=chip>{esc(c)}</span>" for c in g["locked_before"]) or "<span class=sub>None · first game</span>"
        rows = []
        for st in g["draft"]:
            policy = ""
            if "top5" in st:
                mark = "<span class=hit>Top-5 hit</span>" if st["hit"] else "<span class=miss>Top-5 miss</span>"
                policy = f"{mark} · {esc(', '.join(st['top5']))}"
            rows.append(f"<tr><td class=mono>{st['step']}</td><td>{esc(st['kind'])}</td><td class={st['side']}>{esc(st['team'])}</td><td>{esc(st['champion'])}</td><td>{policy}</td></tr>")
        probs = ""
        if g["model"] is not None:
            probs = "<table><tr><th>First Dragon by 14:00</th><th>Blue</th><th>Red</th><th>Neither</th></tr>" + "".join(
                f"<tr><td>{label}</td>{''.join(f'<td>{pct(p)}</td>' for p in ps)}</tr>"
                for label, ps in (("Baseline", g["baseline"]), ("Draft model", g["model"]))) + "</table>"
        gold = "" if g["gold_14m"] is None else f"<p>14m earned gold, blue − red: <b class=mono>{g['gold_14m']['blue_minus_red']:+,.0f}</b> at {g['gold_14m']['seconds']:.0f} s</p>"
        parts.append(f"""<section class=card data-game="{g['number']}"><h2>Game {g['number']} · patch {esc(g['patch'])}</h2>
<p><span class=blue>Blue {esc(g['blue'])}</span> vs <span class=red>Red {esc(g['red'])}</span> · winner <b>{esc(g['winner'] or 'unknown')}</b> · first dragon by 14:00: <b>{esc(g['label'] or 'unresolved')}</b></p>
<p class=sub>Fearless locks before this game</p><p>{locks}</p>
<table><tr><th>Step</th><th>Action</th><th>Team</th><th>Champion</th><th>Frozen policy</th></tr>{''.join(rows)}</table>{probs}{gold}</section>""")
    return "".join(parts)


def fork_page(r: dict) -> str:
    if not r["modeled"]:
        return "<h1>Coach fork not fitted on this pack</h1>"
    rows = []
    for name, arm in r["fork"]["arms"].items():
        checks = " ".join(f"<span class={'pass' if ok else 'fail'}>{esc(k)}</span>" for k, ok in arm["floor"].items() if k != "pass")
        rows.append(f"<tr><td>{esc(name.replace('_', ' '))}</td><td class=mono>{arm['games']}</td><td class=mono>{arm['series']}</td>"
                    f"<td class=mono>{arm['opponents']}</td><td class=mono>{arm['blue_first_dragon']} · {pct(arm['rate'])}</td>"
                    f"<td class=mono>{pct(arm['max_series_share'])}</td><td>{'<b class=pass>Pass</b>' if arm['floor']['pass'] else '<b class=fail>Fail</b>'} · {checks}</td></tr>")
    return f"""<h1>Coach fork · blue takes first dragon by 14:00</h1>
<p class=sub>Exact local membership of the two mutually exclusive arms. The public and judge surfaces only ever see 25-wide counts and 5-point rate bands.</p>
<table><tr><th>Arm</th><th>Games</th><th>Series</th><th>Opponents</th><th>Blue first dragon</th><th>Largest series share</th><th>Release floor</th></tr>{''.join(rows)}</table>"""


@dataclass
class Bench:
    receipts: dict
    sparring: Sparring | None
    names: dict
    label: str

    @classmethod
    def load(cls, pack: Path) -> "Bench":
        a = analyse(pack)
        names = team_names(pack)
        return cls(build_receipts(a, names), Sparring(a) if a.modeled else None, names, pack_label(pack))

    def team(self, tid: str) -> str:
        return self.names.get(tid, tid)


def champion_list(champions) -> str:
    return ",".join(quote(c, safe="") for c in champions)


def spar_href(spar: SparGame, picks: list[str], view: str = "") -> str:
    params = [f"{name}={champion_list(value)}" for name, value in (("carried", spar.carried), ("picks", picks)) if value]
    return f"/spar/{spar.series}/{spar.game.number}{view}" + ("?" + "&".join(params) if params else "")


def bar(p: float, tone: str = "") -> str:
    return f"<div class='bar {tone}'><i style='width:{p * 100:.1f}%'></i></div>"


def spar_index(bench: Bench) -> str:
    sparring = bench.sparring
    if sparring is None:
        return "<h1>Models aren't fitted on this pack, so there's nothing to spar against yet</h1>"
    intro = ("Held-out Fearless games from Game 3 on." if sparring.late
             else "No held-out Game 3+ in this pack, so every held-out game is listed.")
    rows = []
    for spars in sparring.series:
        first = spars[0].game
        d = first.draft
        games = "".join(f"<a class=chip href='{esc(spar_href(s, []))}'>Game {s.game.number}"
                        f"<span class=p>{len(s.vault)} locked</span></a>" for s in spars)
        rows.append(f"<tr><td class=mono>{spars[0].series}</td><td>{esc(first.entry.event)}</td>"
                    f"<td>{esc(bench.team(d.blue))} vs {esc(bench.team(d.red))}</td><td>{games}</td></tr>")
    return f"""<h1>Spar a Fearless draft</h1>
<p class=sub>{intro} Each board keeps the recorded game's bans and Fearless vault fixed. The frozen opponent policy reads every pick; you can take any legal champion for either side. Everything runs on this machine.</p>
<table><tr><th>#</th><th>Event</th><th>Teams</th><th>Spar from</th></tr>{''.join(rows)}</table>"""


def refusal_text(bench: Bench, refusal: Refusal) -> str:
    champ = esc(display(refusal.champion))
    if refusal.kind == "vault":
        return (f"<b>{champ} is in the Fearless vault.</b> {esc(bench.team(refusal.team))} played it in Game {refusal.game}, "
                "so neither team can pick it again this series.")
    if refusal.kind == "banned":
        return f"<b>{champ} is banned in this game</b> by {esc(bench.team(refusal.team))}."
    return f"<b>{champ} is already picked</b> by {esc(bench.team(refusal.team))} in this draft."


def side_column(bench: Bench, board: Board, side: str) -> str:
    spar = board.spar
    d = spar.game.draft
    team = d.blue if side == "blue" else d.red
    bans = "".join(f"<span class='chip ban' data-ban='{esc(c)}'>{esc(display(c))}</span>"
                   for t, c in spar.bans if t == team)
    taken = {t.slot.number: t for t in board.taken}
    rows = []
    for slot in spar.slots:
        if slot.team != team:
            continue
        if slot.number in taken:
            t = taken[slot.number]
            recorded = f" · recorded {esc(display(slot.real))}" if slot.real else ""
            rows.append(f"<li data-picked='{esc(t.champion)}'><span class=n>P{slot.number}</span><span class=champ>{esc(display(t.champion))}</span>"
                        f"<span class=meta>Policy {pct(t.probability)} · #{t.rank}{recorded}</span></li>")
        elif board.clock is not None and slot.number == board.clock.number:
            rows.append(f"<li class=now><span class=n>P{slot.number}</span><span class=champ>On the clock</span></li>")
        else:
            rows.append(f"<li><span class=n>P{slot.number}</span><span class=empty>—</span></li>")
    return (f"<section class='side {side}'><h2 class={side}>{side}</h2><div class=team>{esc(bench.team(team))}</div>"
            f"<div class=bans>{bans}</div><ul class=slots>{''.join(rows)}</ul></section>")


def take(spar: SparGame, picks: list[str], champion: str, p: float | None = None) -> str:
    prob = "" if p is None else f"<span class=p>{pct(p)}</span>"
    return f"<a class=chip href='{esc(spar_href(spar, picks + [champion]))}' data-take='{esc(champion)}'>{esc(display(champion))}{prob}</a>"


def clock_panel(bench: Bench, board: Board) -> str:
    spar, picks, slot = board.spar, board.picks, board.clock
    top = board.options[:5]
    rows = "".join(
        f"<tr data-policy-pick='{esc(c)}' data-policy-p='{p:.6f}'><td class=mono>{i}</td>"
        f"<td><a href='{esc(spar_href(spar, picks + [c]))}' data-take='{esc(c)}'>{esc(display(c))}</a></td>"
        f"<td class=mono>{pct(p)}{bar(p, slot.side)}</td></tr>"
        for i, (c, p) in enumerate(top, start=1))
    more = "".join(take(spar, picks, c, p) for c, p in board.options[5:10])
    by_letter = defaultdict(list)
    for c, _ in sorted(board.options, key=lambda o: display(o[0])):
        by_letter[display(c)[:1].upper()].append(c)
    full = "".join(f"<div><span class=letter>{esc(k)}</span>{''.join(take(spar, picks, c) for c in v)}</div>"
                   for k, v in by_letter.items())
    legal = {c for c, _ in board.options}
    real_line = ""
    if slot.real:
        real = (take(spar, picks, slot.real) if slot.real in legal
                else f"<span class=sub>{esc(display(slot.real))}, already off the table here</span>")
        real_line = f"<p class=sub>Recorded game took {real}</p>"
    return f"""<section class=clock data-on-clock="{slot.number}"><h2>Pick {slot.number} of 10 · on the clock</h2>
<div class='team {slot.side}'>{esc(bench.team(slot.team))} · {slot.side}</div>
<table class=policy><tr><th>#</th><th>Frozen policy top 5</th><th>Probability</th></tr>{rows}</table>
<h2>Policy 6–10</h2><div>{more}</div>
{real_line}
<details><summary>All {len(board.options)} legal champions</summary>{full}</details>
{controls(spar, picks)}</section>"""


def carry_panel(spar: SparGame, picks: list[str]) -> str:
    if spar.next_game is None:
        return ""
    return f"""<form method=post action="{esc(spar_href(spar, [], '/carry'))}">
<input type=hidden name=picks value="{esc(','.join(picks))}">
<button type=submit class=cta><b>Carry into Game {spar.next_game} →</b>
<span class=sub>Lock these 10 champions into the Fearless vault and draft Game {spar.next_game}. This game's bans come back.</span></button>
</form>"""


def dragon_panel(bench: Bench, board: Board) -> str:
    spar = board.spar
    g = spar.game
    fd = board.first_dragon

    def row(label: str, key: str) -> str:
        return f"<tr><td>{label}</td>" + "".join(
            f"<td data-dragon-{key}='{c}' data-p='{fd[key][c]:.4f}' class=mono>{pct(fd[key][c])}{bar(fd[key][c], c)}</td>"
            for c in CLASSES) + "</tr>"
    real = "" if g.label is None else f"<p class=sub>Recorded game: first dragon by 14:00 went <b>{CLASSES[g.label]}</b>.</p>"
    carry = carry_panel(spar, board.picks)
    return f"""<section class=clock data-complete><h2>Draft complete · First Dragon by 14:00</h2>
<table><tr><th></th><th class=blue>Blue takes it</th><th class=red>Red takes it</th><th>Neither</th></tr>
{row("Draft model", "model")}{row("Before the draft", "baseline")}</table>
<p class=sub>Frozen First Dragon model on these two comps, both teams' form and the patch. The baseline ignores picks.</p>{real}
{carry}
{controls(spar, board.picks, complete=True)}</section>"""


def controls(spar: SparGame, picks: list[str], complete: bool = False) -> str:
    if not picks:
        return ""
    export = f"<a href='{esc(spar_href(spar, picks, '/brief'))}' download>Export brief</a>" if complete else ""
    return (f"<div class=controls>{export}<a href='{esc(spar_href(spar, picks[:-1]))}'>Undo last pick</a>"
            f"<a href='{esc(spar_href(spar, []))}'>Start over</a></div>")


def vault_panel(bench: Bench, spar: SparGame) -> str:
    if not spar.vault:
        return "<section class=card><h2>Fearless vault</h2><p class=sub>Empty · first game of the series</p></section>"
    d = spar.game.draft
    groups = defaultdict(list)
    for champ, (number, team) in spar.vault.items():
        groups[(number, team)].append(champ)
    rows = "".join(
        f"<div class=vault-row><span class='sub mono'>Game {number}</span> · {esc(bench.team(team))} "
        + "".join(f"<span class='chip {'blue' if team == d.blue else 'red'}' data-vault='{esc(c)}'>{esc(display(c))}</span>"
                  for c in sorted(champs, key=display)) + "</div>"
        for (number, team), champs in sorted(groups.items(), key=lambda kv: (kv[0][0], kv[0][1] != d.blue)))
    return f"<section class=card><h2>Fearless vault · {len(spar.vault)} champions off the table</h2>{rows}</section>"


def board_page(bench: Bench, board: Board) -> str:
    spar = board.spar
    g = spar.game
    d = g.draft
    banner = "" if board.refusal is None else (
        f"<div class=refusal role=alert data-refused='{esc(board.refusal.champion)}'>Refused. {refusal_text(bench, board.refusal)}</div>")
    middle = clock_panel(bench, board) if board.clock is not None else dragon_panel(bench, board)
    ban_sub = ("the recorded game's ten bans are fixed and off the table for every pick, along with the "
               f"{len(spar.vault)}-champion Fearless vault." if spar.bans
               else f"carried from your Game {g.number - 1} spar. No fixed bans, so last game's bans are back in the pool; "
               f"{len(spar.vault)} champions are in the Fearless vault.")
    return f"""<p class=sub><a href="/spar">← All sparring games</a></p>
<h1><span class=blue>{esc(bench.team(d.blue))}</span> vs <span class=red>{esc(bench.team(d.red))}</span> · Game {g.number}</h1>
<p class=sub>{esc(g.entry.event)} · patch {esc(g.patch)} · {ban_sub}</p>
{banner}<div class=board>{side_column(bench, board, "blue")}{middle}{side_column(bench, board, "red")}</div>
{vault_panel(bench, spar)}"""


def brief_page(bench: Bench, board: Board) -> str:
    sparring = bench.sparring
    spar = board.spar
    g = spar.game
    d = g.draft
    blue, red = bench.team(d.blue), bench.team(d.red)
    rows = []
    for k, t in enumerate(board.taken):
        p, legal = sparring.policy_view(spar, t.slot, board.taken[:k])
        top = ", ".join(f"{display(sparring.universe[i])} ({pct(p[i])})" for i in top_k(p, legal, 5))
        rows.append(f"<tr><td class=mono>P{t.slot.number}</td><td class={t.slot.side}>{esc(bench.team(t.slot.team))}</td>"
                    f"<td><b>{esc(display(t.champion))}</b></td><td class=mono>{pct(t.probability)}</td>"
                    f"<td class=mono>#{t.rank}</td><td>{esc(top)}</td></tr>")
    fd = board.first_dragon
    dragon = "".join(f"<tr><td>{label}</td>" + "".join(f"<td class=mono>{pct(fd[key][c])}</td>" for c in CLASSES) + "</tr>"
                     for label, key in (("Draft model", "model"), ("Before the draft", "baseline")))
    if spar.next_game is None:
        locks, heading = spar.vault, f"Fearless vault for Game {g.number} · the series ends here"
    else:
        locks = dict(spar.vault) | {t.champion: (g.number, t.slot.team) for t in board.taken}
        heading = f"Fearless locks carried into Game {spar.next_game}"
    groups = defaultdict(list)
    for champ, (number, team) in locks.items():
        groups[(number, team)].append(champ)
    vault = "".join(
        f"<div class=vault-row><span class='sub mono'>Game {number}</span> · {esc(bench.team(team))} "
        + "".join(f"<span class='chip {'blue' if team == d.blue else 'red'}'>{esc(display(c))}</span>"
                  for c in sorted(champs, key=display)) + "</div>"
        for (number, team), champs in sorted(groups.items(), key=lambda kv: (kv[0][0], kv[0][1] != d.blue)))
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sparring brief · {esc(blue)} vs {esc(red)} · Game {g.number}</title><style>{CSS}</style></head><body>
<header><span class="brand">WARGRAPH</span><span class=sub>Sparring brief</span><span class="pack">{esc(bench.label)}</span></header>
<main><h1><span class=blue>{esc(blue)}</span> vs <span class=red>{esc(red)}</span> · Game {g.number}</h1>
<p class=sub>{esc(g.entry.event)} · patch {esc(g.patch)} · {len(spar.vault)} champions in the Fearless vault before the draft</p>
<h2>Sparred draft and frozen policy</h2>
<table><tr><th>Pick</th><th>Team</th><th>Champion</th><th>Policy</th><th>Rank</th><th>Policy top 5 at this pick</th></tr>{''.join(rows)}</table>
<h2>First Dragon by 14:00</h2>
<table><tr><th></th><th class=blue>Blue takes it</th><th class=red>Red takes it</th><th>Neither</th></tr>{dragon}</table>
<h2>{heading} · {len(locks)} champions</h2><section class=card>{vault}</section>
</main></body></html>"""


def parse_list(values: dict, name: str) -> list[str]:
    raw = values.get(name, [""])[-1]
    return [c.strip().lower() for c in raw.split(",") if c.strip()]


NOT_FOUND = (404, "Not found", "<h1>Not found</h1>")
SERIES_PATH = re.compile(r"/series/([0-9]+)")
SPAR_PATH = re.compile(r"/spar/([0-9]+)/([0-9]+)(/brief|/carry)?")
MAX_FORM_BYTES = 4096

Reply = tuple[int, dict, bytes]


def html_reply(bench: Bench, status: int, title: str, body: str, headers: dict | None = None) -> Reply:
    return status, headers or {}, page(title, body, bench.label)


def located_board(bench: Bench, match: re.Match, values: dict) -> Board | None:
    spar = bench.sparring.resolve(int(match.group(1)), int(match.group(2)), parse_list(values, "carried"))
    return spar and bench.sparring.board(spar, parse_list(values, "picks"))


def route_page(bench: Bench, path: str) -> tuple[int, str, str]:
    receipts = bench.receipts
    if path == "/":
        return 200, "Late series", index_page(receipts)
    if path == "/fork":
        return 200, "Coach fork", fork_page(receipts)
    if path == "/spar":
        return 200, "Spar", spar_index(bench)
    series = SERIES_PATH.fullmatch(path)
    if series:
        n = int(series.group(1))
        return (200, f"Series {n}", series_page(receipts, n)) if 1 <= n <= len(receipts["series"]) else NOT_FOUND
    return NOT_FOUND


def route_get(bench: Bench, target: str) -> Reply:
    parts = urlsplit(target)
    spar_match = SPAR_PATH.fullmatch(parts.path)
    if not (bench.sparring and spar_match) or spar_match.group(3) == "/carry":
        return html_reply(bench, *route_page(bench, parts.path))
    try:
        board = located_board(bench, spar_match, parse_qs(parts.query, keep_blank_values=True))
    except BadDraft as error:
        return html_reply(bench, 400, "Bad draft", f"<h1>{esc(error)}</h1><p><a href='/spar'>All sparring games</a></p>")
    if board is None:
        return html_reply(bench, *NOT_FOUND)
    spar = board.spar
    title = f"Spar · Game {spar.game.number}"
    if spar_match.group(3) != "/brief":
        return html_reply(bench, 409 if board.refusal else 200, title, board_page(bench, board))
    if board.refusal is not None:
        return html_reply(bench, 409, "Refused", f"<h1>Refused.</h1><p>{refusal_text(bench, board.refusal)}</p>")
    if board.clock is not None:
        return html_reply(bench, 400, "Bad draft", "<h1>Finish all 10 picks before exporting a brief</h1>")
    name = f"wargraph-sparring-brief-s{spar.series}-g{spar.game.number}.html"
    return 200, {"Content-Disposition": f'attachment; filename="{name}"'}, brief_page(bench, board).encode()


def route_post(bench: Bench, target: str, form: str) -> Reply:
    parts = urlsplit(target)
    spar_match = SPAR_PATH.fullmatch(parts.path)
    if not (bench.sparring and spar_match and spar_match.group(3) == "/carry"):
        return html_reply(bench, 501, "Not supported", "<h1>Only a finished spar can be posted, to carry it</h1>")
    try:
        values = parse_qs(parts.query, keep_blank_values=True) | {"picks": parse_qs(form).get("picks", [""])}
        board = located_board(bench, spar_match, values)
    except BadDraft as error:
        return html_reply(bench, 422, "Can't carry", f"<h1>{esc(error)}</h1>")
    if board is None:
        return html_reply(bench, *NOT_FOUND)
    if board.refusal is not None:
        return html_reply(bench, 422, "Can't carry", f"<h1>Can't carry this draft.</h1><p>{refusal_text(bench, board.refusal)}</p>")
    if board.clock is not None:
        return html_reply(bench, 422, "Can't carry", f"<h1>Only a finished draft carries: {len(board.taken)} of 10 picks made</h1>")
    if board.spar.next_game is None:
        return html_reply(bench, 422, "Can't carry", "<h1>Game 5 ends the series, so there is no next game</h1>")
    return 303, {"Location": spar_href(bench.sparring.carry(board), [])}, b""


class Handler(BaseHTTPRequestHandler):
    server: "LocalServer"

    def log_message(self, format, *args):
        return

    def send(self, status: int, headers: dict, body: bytes):
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        for name, value in headers.items():
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def loopback(self) -> bool:
        port = self.server.server_address[1]
        if self.client_address[0] == LOOPBACK and self.headers.get("Host") in {f"{name}:{port}" for name in LOOPBACK_NAMES}:
            return True
        self.send(403, {}, b"Loopback only")
        return False

    def do_GET(self):
        if self.loopback():
            self.send(*route_get(self.server.bench, self.path))

    def do_POST(self):
        if not self.loopback():
            return
        bench = self.server.bench
        length = self.headers.get("Content-Length", "0")
        if not length.isdigit():
            self.send(*html_reply(bench, 400, "Bad request", "<h1>Content-Length must be a byte count</h1>"))
        elif int(length) > MAX_FORM_BYTES:
            self.send(*html_reply(bench, 413, "Too large", "<h1>A carry form is a few hundred bytes</h1>"))
        else:
            self.send(*route_post(bench, self.path, self.rfile.read(int(length)).decode("utf-8", errors="replace")))


class PortInUse(OSError):
    pass


class LocalServer(ThreadingHTTPServer):
    bench: Bench


@dataclass
class Workstation:
    server: LocalServer
    thread: threading.Thread
    url: str

    def stop(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()


def start_local(pack: Path, port: int = 0) -> Workstation:
    try:
        server = LocalServer((LOOPBACK, port), Handler)
    except OSError as error:
        if error.errno != errno.EADDRINUSE:
            raise
        raise PortInUse(f"{LOOPBACK}:{port} is already in use") from error
    try:
        server.bench = Bench.load(pack)
    except BaseException:
        server.server_close()
        raise
    thread = threading.Thread(target=server.serve_forever, name="wargraph-local", daemon=True)
    thread.start()
    return Workstation(server, thread, f"http://{LOOPBACK}:{server.server_address[1]}/")
