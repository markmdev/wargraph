from __future__ import annotations

import html
import threading
from collections import defaultdict
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from .diagnostic import Analysis, analyse, fork_arms
from .games import CLASSES
from .index import read_csv
from .policy import top_k
from .release import floor_checks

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


def build_receipts(pack: Path) -> dict:
    a = analyse(pack)
    if not a.modeled:
        return {"modeled": False, "series": [], "fork": None, "depth": a.depth}
    names = team_names(pack)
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
.badge{margin-left:auto;border:1px solid #c98a12;color:#f2b33d;padding:5px 10px;font:600 11px/1 ui-monospace,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase}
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
.card{border:1px solid #1d232d;background:#10151c;padding:16px 18px;margin:14px 0}
.pass{color:#c6f432}.fail{color:#ff7a59}
.mono{font-family:ui-monospace,Menlo,monospace}
"""


def page(title: str, body: str) -> bytes:
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)} · WARGRAPH local</title><style>{CSS}</style></head><body>
<header><span class="brand">WARGRAPH</span><nav><a href="/">Late series</a><a href="/fork">Coach fork</a></nav>
<span class="badge">Local · your pack · loopback only</span></header><main>{body}</main></body></html>""".encode()


def esc(value) -> str:
    return html.escape(str(value))


def pct(p) -> str:
    return "—" if p is None else f"{p * 100:.1f}%"


def index_page(r: dict) -> bytes:
    if not r["modeled"]:
        return page("Late series", "<h1>Not enough pre-cutoff games to fit models on this pack</h1>")
    depth = r["depth"]
    rows = "".join(
        f"<tr><td class=mono>{i}</td><td>{esc(s['event'])}</td><td><a href='/series/{i}'>{esc(s['teams'][0])} vs {esc(s['teams'][1])}</a></td>"
        f"<td>{len(s['games'])}</td><td class=mono>{esc(' → '.join(s['score_path']))}</td></tr>"
        for i, s in enumerate(r["series"], start=1))
    body = f"""<h1>Held-out series that reached Game 4 or 5</h1>
<p class=sub>Exact series from your own pack, scored by models frozen on pre-cutoff games. Game 4: <b>{depth['game_4']}</b> · Game 5: <b>{depth['game_5']}</b>. Nothing leaves this machine.</p>
<table><tr><th>#</th><th>Event</th><th>Series</th><th>Games</th><th>Score path</th></tr>{rows}</table>"""
    return page("Late series", body)


def series_page(r: dict, n: int) -> bytes:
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
    return page(f"Series {n}", "".join(parts))


def fork_page(r: dict) -> bytes:
    if not r["modeled"]:
        return page("Coach fork", "<h1>Coach fork not fitted on this pack</h1>")
    rows = []
    for name, arm in r["fork"]["arms"].items():
        checks = " ".join(f"<span class={'pass' if ok else 'fail'}>{esc(k)}</span>" for k, ok in arm["floor"].items() if k != "pass")
        rows.append(f"<tr><td>{esc(name.replace('_', ' '))}</td><td class=mono>{arm['games']}</td><td class=mono>{arm['series']}</td>"
                    f"<td class=mono>{arm['opponents']}</td><td class=mono>{arm['blue_first_dragon']} · {pct(arm['rate'])}</td>"
                    f"<td class=mono>{pct(arm['max_series_share'])}</td><td>{'<b class=pass>Pass</b>' if arm['floor']['pass'] else '<b class=fail>Fail</b>'} · {checks}</td></tr>")
    body = f"""<h1>Coach fork · blue takes first dragon by 14:00</h1>
<p class=sub>Exact local membership of the two mutually exclusive arms. The public and judge surfaces only ever see 25-wide counts and 5-point rate bands.</p>
<table><tr><th>Arm</th><th>Games</th><th>Series</th><th>Opponents</th><th>Blue first dragon</th><th>Largest series share</th><th>Release floor</th></tr>{''.join(rows)}</table>"""
    return page("Coach fork", body)


class Handler(BaseHTTPRequestHandler):
    receipts: dict

    def log_message(self, format, *args):
        return

    def send(self, status: int, body: bytes):
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        port = self.server.server_address[1]
        if self.client_address[0] != LOOPBACK or self.headers.get("Host") not in {f"{name}:{port}" for name in LOOPBACK_NAMES}:
            self.send(403, b"Loopback only")
            return
        receipts = self.receipts
        path = self.path.split("?", 1)[0]
        if path == "/":
            self.send(200, index_page(receipts))
        elif path == "/fork":
            self.send(200, fork_page(receipts))
        elif path.startswith("/series/") and path[8:].isdigit() and 1 <= int(path[8:]) <= len(receipts["series"]):
            self.send(200, series_page(receipts, int(path[8:])))
        else:
            self.send(404, page("Not found", "<h1>Not found</h1>"))


@dataclass
class Workstation:
    server: ThreadingHTTPServer
    thread: threading.Thread
    url: str

    def stop(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()


def start_local(pack: Path, port: int = 0) -> Workstation:
    handler = type("LocalHandler", (Handler,), {"receipts": build_receipts(pack)})
    server = ThreadingHTTPServer((LOOPBACK, port), handler)
    thread = threading.Thread(target=server.serve_forever, name="wargraph-local", daemon=True)
    thread.start()
    return Workstation(server, thread, f"http://{LOOPBACK}:{server.server_address[1]}/")
