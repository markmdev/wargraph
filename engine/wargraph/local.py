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
from .spar import BadDraft, Board, Refusal, Slot, SparGame, Sparring, Taken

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


def spar_href(spar: SparGame, picks: list[str]) -> str:
    base = f"/spar/{spar.series}/{spar.game.number}"
    params = []
    if spar.carried:
        params.append("carried=" + ",".join(quote(c, safe="") for c in spar.carried))
    if picks:
        params.append("picks=" + ",".join(quote(c, safe="") for c in picks))
    return base + ("?" + "&".join(params) if params else "")


def brief_href(spar: SparGame, picks: list[str]) -> str:
    base = f"/spar/{spar.series}/{spar.game.number}/brief"
    params = []
    if spar.carried:
        params.append("carried=" + ",".join(quote(c, safe="") for c in spar.carried))
    if picks:
        params.append("picks=" + ",".join(quote(c, safe="") for c in picks))
    return base + ("?" + "&".join(params) if params else "")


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
    if spar.game.number not in (3, 4):
        return ""
    carried_val = ",".join(spar.carried) if spar.carried else ""
    carried_input = f"<input type=hidden name=carried value='{esc(carried_val)}'>" if carried_val else ""
    carried_query = f"?carried={quote(carried_val, safe=',')}" if carried_val else ""
    next_game = spar.game.number + 1
    action = f"/spar/{spar.series}/{spar.game.number}/carry{carried_query}"
    return f"""<form method=POST action="{esc(action)}">
<input type=hidden name=picks value="{esc(','.join(picks))}">
{carried_input}
<button type=submit class=cta><b>Carry into Game {next_game} →</b>
<span class=sub>Carry this 10-champion draft into the Fearless vault for Game {next_game} with free bans.</span></button>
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
    export = f"<a href='{esc(brief_href(spar, picks))}'>Export brief</a>" if complete else ""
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
               else f"no fixed bans, with the {len(spar.vault)}-champion Fearless vault.")
    return f"""<p class=sub><a href="/spar">← All sparring games</a></p>
<h1><span class=blue>{esc(bench.team(d.blue))}</span> vs <span class=red>{esc(bench.team(d.red))}</span> · Game {g.number}</h1>
<p class=sub>{esc(g.entry.event)} · patch {esc(g.patch)} · {ban_sub}</p>
{banner}<div class=board>{side_column(bench, board, "blue")}{middle}{side_column(bench, board, "red")}</div>
{vault_panel(bench, spar)}"""


def brief_page(bench: Bench, board: Board) -> str:
    spar = board.spar
    g = spar.game
    d = g.draft
    blue_name = bench.team(d.blue)
    red_name = bench.team(d.red)
    picks_rows = []
    taken_so_far = []
    for slot, champion in zip(spar.slots, board.picks):
        p, legal = bench.sparring.policy_view(spar, slot, taken_so_far)
        ranked = top_k(p, legal, 5)
        top5_list = ", ".join(f"{display(bench.sparring.universe[i])} ({pct(p[i])})" for i in ranked)
        chosen_ix = bench.sparring.tables.ix[champion]
        chosen_p = float(p[chosen_ix])
        chosen_rank = int((p > chosen_p).sum()) + 1
        team_name = bench.team(slot.team)
        picks_rows.append(f"""<tr>
<td class=mono>P{slot.number}</td>
<td class={slot.side}>{esc(team_name)} ({slot.side})</td>
<td><b>{esc(display(champion))}</b></td>
<td class=mono>{pct(chosen_p)}</td>
<td class=mono>#{chosen_rank}</td>
<td>{esc(top5_list)}</td>
</tr>""")
        taken_so_far.append(Taken(slot, champion, chosen_p, chosen_rank))

    fd = board.first_dragon
    def fd_row(label: str, key: str) -> str:
        return f"<tr><td>{label}</td>" + "".join(
            f"<td class=mono>{pct(fd[key][c])}</td>" for c in CLASSES) + "</tr>"
    dragon_table = f"""<table>
<tr><th>First Dragon by 14:00</th><th class=blue>Blue takes it</th><th class=red>Red takes it</th><th>Neither</th></tr>
{fd_row("Draft model", "model")}
{fd_row("Before the draft", "baseline")}
</table>"""

    locks_next = dict(spar.vault)
    for t in board.taken:
        locks_next[t.champion] = (g.number, t.slot.team)
    groups = defaultdict(list)
    for champ, (number, team) in locks_next.items():
        groups[(number, team)].append(champ)
    vault_rows = "".join(
        f"<div class=vault-row><span class='sub mono'>Game {number}</span> · {esc(bench.team(team))} "
        + "".join(f"<span class='chip {'blue' if team == d.blue else 'red'}'>{esc(display(c))}</span>"
                  for c in sorted(champs, key=display)) + "</div>"
        for (number, team), champs in sorted(groups.items(), key=lambda kv: (kv[0][0], kv[0][1] != d.blue)))

    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sparring Brief · {esc(blue_name)} vs {esc(red_name)} · Game {g.number}</title>
<style>{CSS}</style></head><body>
<header><span class="brand">WARGRAPH SPARRING BRIEF</span>
<span class="pack">{esc(bench.label)}</span><span class="badge">Loopback only</span></header>
<main>
<h1><span class=blue>{esc(blue_name)}</span> vs <span class=red>{esc(red_name)}</span> · Game {g.number}</h1>
<p class=sub>{esc(g.entry.event)} · patch {esc(g.patch)} · region {esc(g.region)}</p>

<h2>Sparred draft picks & policy ranking</h2>
<table>
<tr><th>Step</th><th>Team</th><th>Pick</th><th>Probability</th><th>Rank</th><th>Frozen policy top 5</th></tr>
{''.join(picks_rows)}
</table>

<h2>First Dragon odds</h2>
{dragon_table}

<h2>Fearless locks carried into Game {g.number + 1} ({len(locks_next)} champions)</h2>
<section class=card>{vault_rows}</section>
</main></body></html>"""


def parse_picks(query: str) -> list[str]:
    raw = parse_qs(query, keep_blank_values=True).get("picks", [""])[-1]
    return [c.strip().lower() for c in raw.split(",") if c.strip()]


def parse_carried(query: str) -> list[str]:
    raw = parse_qs(query, keep_blank_values=True).get("carried", [""])[-1]
    return [c.strip().lower() for c in raw.split(",") if c.strip()]


NOT_FOUND = (404, "Not found", "<h1>Not found</h1>", {})
SERIES_PATH = re.compile(r"/series/([0-9]+)")
SPAR_PATH = re.compile(r"/spar/([0-9]+)/([0-9]+)")
CARRY_PATH = re.compile(r"/spar/([0-9]+)/([0-9]+)/carry")
BRIEF_PATH = re.compile(r"/spar/([0-9]+)/([0-9]+)/brief")


def route_get(bench: Bench, target: str) -> tuple[int, str, str, dict]:
    parts = urlsplit(target)
    path = parts.path
    receipts = bench.receipts
    if path == "/":
        return 200, "Late series", index_page(receipts), {}
    if path == "/fork":
        return 200, "Coach fork", fork_page(receipts), {}
    if path == "/spar":
        return 200, "Spar", spar_index(bench), {}
    series = SERIES_PATH.fullmatch(path)
    if series:
        n = int(series.group(1))
        return ((200, f"Series {n}", series_page(receipts, n), {})
                if 1 <= n <= len(receipts["series"]) else (404, "Not found", "<h1>Not found</h1>", {}))
    brief_match = BRIEF_PATH.fullmatch(path)
    if brief_match:
        if not bench.sparring:
            return 404, "Not found", "<h1>Not found</h1>", {}
        s_num, g_num = int(brief_match.group(1)), int(brief_match.group(2))
        carried = parse_carried(parts.query)
        try:
            spar = bench.sparring.resolve(s_num, g_num, carried)
        except BadDraft as error:
            return 400, "Bad draft", f"<h1>{esc(error)}</h1>", {}
        if not spar:
            return 404, "Not found", "<h1>Not found</h1>", {}
        picks = parse_picks(parts.query)
        if len(picks) != 10:
            return 400, "Bad draft", f"<h1>Draft incomplete ({len(picks)} of 10 picks)</h1>", {}
        try:
            board = bench.sparring.board(spar, picks)
        except BadDraft as error:
            return 400, "Bad draft", f"<h1>{esc(error)}</h1>", {}
        if board.refusal:
            return 409, "Refused", f"<h1>Refused: {refusal_text(bench, board.refusal)}</h1>", {}
        filename = f"wargraph-sparring-brief-s{spar.series}-g{spar.game.number}.html"
        return 200, f"Sparring brief · Game {spar.game.number}", brief_page(bench, board), {
            "Content-Disposition": f'attachment; filename="{filename}"',
        }
    spar_match = SPAR_PATH.fullmatch(path)
    if not spar_match or not bench.sparring:
        return 404, "Not found", "<h1>Not found</h1>", {}
    s_num, g_num = int(spar_match.group(1)), int(spar_match.group(2))
    carried = parse_carried(parts.query)
    try:
        spar = bench.sparring.resolve(s_num, g_num, carried)
    except BadDraft as error:
        return 400, "Bad draft", f"<h1>{esc(error)}</h1>", {}
    if not spar:
        return 404, "Not found", "<h1>Not found</h1>", {}
    try:
        board = bench.sparring.board(spar, parse_picks(parts.query))
    except BadDraft as error:
        return 400, "Bad draft", f"<h1>{esc(error)}</h1><p><a href='{esc(spar_href(spar, []))}'>Back to the board</a></p>", {}
    title = f"Spar · Game {spar.game.number}"
    return (409 if board.refusal else 200), title, board_page(bench, board), {}


def route_post(bench: Bench, target: str, body_bytes: bytes) -> tuple[int, dict, str]:
    parts = urlsplit(target)
    carry_match = CARRY_PATH.fullmatch(parts.path)
    if not carry_match:
        return 501, {}, "<h1>Not implemented</h1>"
    if not bench.sparring:
        return 404, {}, "<h1>Not found</h1>"
    s_num, g_num = int(carry_match.group(1)), int(carry_match.group(2))
    if g_num not in (3, 4):
        return 422, {}, "<h1>Only Game 3 and Game 4 drafts can be carried</h1>"
    form = parse_qs(body_bytes.decode(errors="replace"), keep_blank_values=True)
    picks_raw = form.get("picks", [""])[-1]
    picks = [c.strip().lower() for c in picks_raw.split(",") if c.strip()]
    carried_raw = form.get("carried", [""])[-1]
    carried = [c.strip().lower() for c in carried_raw.split(",") if c.strip()]
    if not carried:
        carried = parse_carried(parts.query)
    try:
        spar = bench.sparring.resolve(s_num, g_num, carried)
    except BadDraft as error:
        return 422, {}, f"<h1>{esc(error)}</h1>"
    if not spar:
        return 404, {}, "<h1>Not found</h1>"
    if len(picks) != 10:
        return 422, {}, f"<h1>Incomplete draft: {len(picks)} of 10 picks</h1>"
    unknown = [c for c in picks if c not in bench.sparring.tables.ix]
    if unknown:
        return 422, {}, f"<h1>Unknown champion key: {esc(unknown[0])}</h1>"
    try:
        board = bench.sparring.board(spar, picks)
    except BadDraft as error:
        return 422, {}, f"<h1>{esc(error)}</h1>"
    if board.refusal is not None:
        return 422, {}, f"<h1>Refused: {refusal_text(bench, board.refusal)}</h1>"
    if len(board.taken) != 10:
        return 422, {}, "<h1>Incomplete draft</h1>"
    next_game = g_num + 1
    carried_next = (spar.carried or ()) + tuple(board.picks)
    loc = f"/spar/{spar.series}/{next_game}?carried=" + ",".join(quote(c, safe="") for c in carried_next)
    return 303, {"Location": loc}, ""


def route(bench: Bench, target: str) -> tuple[int, str, str]:
    status, title, body, _ = route_get(bench, target)
    return status, title, body


class Handler(BaseHTTPRequestHandler):
    server: "LocalServer"

    def log_message(self, format, *args):
        return

    def send(self, status: int, body: bytes, headers: dict | None = None):
        self.send_response(status)
        if not headers or "Content-Type" not in headers:
            self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        if headers:
            for k, v in headers.items():
                self.send_header(k, v)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def check_access(self) -> bool:
        port = self.server.server_address[1]
        if self.client_address[0] != LOOPBACK or self.headers.get("Host") not in {f"{name}:{port}" for name in LOOPBACK_NAMES}:
            self.send(403, b"Loopback only")
            return False
        return True

    def do_GET(self):
        if not self.check_access():
            return
        bench = self.server.bench
        status, title, body, headers = route_get(bench, self.path)
        if headers and "Content-Disposition" in headers:
            self.send(status, body.encode() if isinstance(body, str) else body, headers)
        else:
            self.send(status, page(title, body, bench.label) if isinstance(body, str) else body, headers)

    def do_POST(self):
        if not self.check_access():
            return
        bench = self.server.bench
        length = int(self.headers.get("Content-Length", 0))
        body_bytes = self.rfile.read(length) if length > 0 else b""
        status, headers, body = route_post(bench, self.path, body_bytes)
        self.send(status, page("Spar carry", body, bench.label) if isinstance(body, str) else body, headers)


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
