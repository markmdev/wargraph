from __future__ import annotations

import argparse
import json
import re
import sys
import tempfile
import warnings
from pathlib import Path

import numpy as np

from wargraph.canary import canaries_for, scan
from wargraph.diagnostic import run
from wargraph.guard import assert_allowlisted
from wargraph.synthetic import build_pack

EXIT = {"GO": 0, "NO-GO": 1, "BLOCKED": 2}
TOOL = "wargraph-day1-diagnostic"


def safe_type(error: BaseException) -> str:
    name = type(error).__name__
    return name if re.fullmatch(r"[A-Z][A-Za-z]{2,40}(Error|Exception|Warning)", name) else "UnclassifiedError"


def self_test(out: Path) -> dict:
    with tempfile.TemporaryDirectory(prefix="wargraph-synthetic-") as tmp:
        pack = build_pack(Path(tmp) / "pack")
        canaries = canaries_for(pack)
        summary = run(pack.root, out, "synthetic")
        hits = scan(json.dumps(summary), canaries)
    summary["self_test"] = {"canaries_checked": len(canaries), "canary_hits": hits}
    summary["gates"]["self_test_zero_canary_hits"] = {"value": hits, "threshold": 0, "pass": hits == 0}
    if hits:
        summary["verdict"] = "NO-GO"
    return summary


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="day1_diagnostic.py")
    parser.add_argument("--pack", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--synthetic-self-test", action="store_true")
    args = parser.parse_args(argv)
    if not args.synthetic_self_test and args.pack is None:
        parser.error("--pack is required unless --synthetic-self-test is set")
    mode = "synthetic" if args.synthetic_self_test else "pack"
    warnings.simplefilter("error")
    np.seterr(all="raise")
    try:
        args.out.mkdir(parents=True, exist_ok=True)
        summary = self_test(args.out) if args.synthetic_self_test else run(args.pack, args.out, mode)
        summary = assert_allowlisted(summary)
    except Exception as error:
        summary = {"tool": TOOL, "mode": mode, "verdict": "BLOCKED", "error": {"type": safe_type(error)}}
    text = json.dumps(summary, indent=2)
    (args.out / "gate_summary.json").write_text(text + "\n")
    print(text)
    return EXIT[summary["verdict"]]


if __name__ == "__main__":
    sys.exit(main())
