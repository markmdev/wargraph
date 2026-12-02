from __future__ import annotations

import argparse
import json
import signal
import sys
import tempfile
import webbrowser
from pathlib import Path

from .cards import CardError, scorecard, verified_payload
from .diagnostic import run
from .local import PortInUse, start_local
from .synthetic import build_pack


def inside_checkout(path: Path) -> bool:
    return any((parent / "engine" / "wargraph" / "cards.py").is_file() for parent in path.resolve().parents)


def cmd_cards(args) -> int:
    if inside_checkout(args.out):
        print("wargraph cards: write judge receipts outside the repository, never into a tracked tree", file=sys.stderr)
        return 2
    try:
        summary = json.loads(args.summary.read_text())
    except (OSError, json.JSONDecodeError):
        print("wargraph cards: could not read the gate summary", file=sys.stderr)
        return 2
    try:
        payload = verified_payload(summary, args.provenance)
    except CardError as error:
        print(f"wargraph cards: {error}", file=sys.stderr)
        return 1
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n")
    return 0


def cmd_demo(args) -> int:
    with tempfile.TemporaryDirectory(prefix="wargraph-demo-") as tmp:
        pack = build_pack(Path(tmp) / "pack")
        summary = run(pack.root, Path(tmp) / "out", "synthetic")
    try:
        public = scorecard(summary, "synthetic")
    except CardError as error:
        print(f"wargraph demo: {error}", file=sys.stderr)
        return 1
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(public, indent=2, ensure_ascii=False) + "\n")
    return 0


def cmd_local(args) -> int:
    pack = args.pack
    if not (pack / "lol" / "series.csv").is_file():
        print("wargraph local: no LoL starter pack at that path (expected lol/series.csv)", file=sys.stderr)
        return 2
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    workstation = None
    try:
        workstation = start_local(pack, args.port)
        print(workstation.url, flush=True)
        if not args.no_open:
            webbrowser.open(workstation.url)
        workstation.thread.join()
    except PortInUse as error:
        print(f"wargraph local: {error}; pass another --port, or --port 0 for a free one", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("Stopped. Receipts lived in memory only.", file=sys.stderr)
    finally:
        if workstation is not None:
            workstation.stop()
    return 0


def cmd_synthetic(args) -> int:
    pack = build_pack(args.out)
    print(f"{pack.root} · {len(pack.series)} synthetic series", flush=True)
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="wargraph", description="WARGRAPH engine")
    sub = parser.add_subparsers(dest="command", required=True)

    local = sub.add_parser("local", help="Open a loopback-only workstation on your own LoL starter pack")
    local.add_argument("--pack", type=Path, required=True, help="Starter pack root, the folder holding lol/ and meta/")
    local.add_argument("--port", type=int, default=0, help="Loopback port (0 picks a free one)")
    local.add_argument("--no-open", action="store_true", help="Print the URL without opening a browser")
    local.set_defaults(run=cmd_local)

    cards = sub.add_parser("cards", help="Build the judge-only scorecard and receipt cards for the /verified KV store")
    cards.add_argument("--summary", type=Path, required=True, help="Allowlisted gate_summary.json from a pack run")
    cards.add_argument("--provenance", choices=("real_pack", "synthetic"), required=True,
                       help="real_pack only for a run on the licensed starter pack")
    cards.add_argument("--out", type=Path, required=True, help="Private path outside this repository")
    cards.set_defaults(run=cmd_cards)

    demo = sub.add_parser("demo", help="Run the pipeline on the invented synthetic pack and write the public scorecard")
    demo.add_argument("--out", type=Path, required=True)
    demo.set_defaults(run=cmd_demo)

    synthetic = sub.add_parser("synthetic", help="Write the invented synthetic starter pack used by tests and demos")
    synthetic.add_argument("--out", type=Path, required=True)
    synthetic.set_defaults(run=cmd_synthetic)

    args = parser.parse_args(argv)
    return args.run(args)


if __name__ == "__main__":
    sys.exit(main())
