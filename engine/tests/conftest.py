import json
import subprocess
import sys
from pathlib import Path

import pytest

from wargraph.synthetic import build_pack

ENGINE = Path(__file__).resolve().parents[1]


def run_cli(*args, cwd=ENGINE):
    return subprocess.run([sys.executable, "day1_diagnostic.py", *map(str, args)], cwd=cwd, capture_output=True,
                          text=True, timeout=900)


@pytest.fixture(scope="session")
def synthetic_pack(tmp_path_factory):
    return build_pack(tmp_path_factory.mktemp("pack"))


@pytest.fixture(scope="session")
def pack_run(synthetic_pack, tmp_path_factory):
    out = tmp_path_factory.mktemp("private-out")
    completed = run_cli("--pack", synthetic_pack.root, "--out", out)
    return completed, out, json.loads(completed.stdout)
