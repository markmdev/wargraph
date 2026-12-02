import json
import shutil

import pytest

from conftest import run_cli
from wargraph.canary import canaries_for, scan
from wargraph.guard import LeakError, assert_allowlisted


@pytest.mark.parametrize("summary", [
    {"value": "2710037"},
    {"value": "2710037-g1-20cf6aa8"},
    {"value": "2026-04-15T18:00:00.000Z"},
    {"value": "zqvorael"},
    {"value": "lol/events_2710037_grid.jsonl.zst"},
    {"2710037": 1},
    {"Champion": 1},
    {"value": float("nan")},
    {"value": b"bytes"},
])
def test_guard_rejects_row_shaped_values(summary):
    with pytest.raises(LeakError):
        assert_allowlisted(summary)


def test_guard_accepts_aggregates():
    assert_allowlisted({"n_band": "50-74", "rate_band": "45-50%", "freeze_hash": "0123456789abcdef",
                        "status": "local_only", "values": [1, 2.5, None, True], "field": "player_totalmoneyearned"})


def test_pack_run_leaks_no_canary(pack_run, synthetic_pack):
    completed, out, summary = pack_run
    canaries = canaries_for(synthetic_pack)
    assert len(canaries) > 5_000
    assert completed.stderr == ""
    assert scan(completed.stdout, canaries) == 0
    assert scan((out / "gate_summary.json").read_text(), canaries) == 0


def test_canaries_do_reach_the_local_evidence(pack_run, synthetic_pack):
    _, out, _ = pack_run
    assert scan((out / "local" / "evidence.json").read_text(), canaries_for(synthetic_pack)) > 0


def test_private_evidence_stays_in_out_folder(pack_run):
    completed, out, _ = pack_run
    evidence = json.loads((out / "local" / "evidence.json").read_text())
    examples = evidence["late_series_examples"]
    assert len(examples) == 2 and all(e["fearless_locks_verified"] for e in examples)
    assert all(e["late_game_number"] >= 4 for e in examples)
    for example in examples:
        assert example["series_id"] not in completed.stdout
        assert all(gid not in completed.stdout for gid in example["game_ids"])
    files = sorted(p.relative_to(out).as_posix() for p in out.rglob("*") if p.is_file())
    assert files == ["gate_summary.json", "local/evidence.json"]


def test_missing_pack_blocks_without_echoing_path(tmp_path):
    secret = tmp_path / "Zqx-private-pack-2710037"
    completed = run_cli("--pack", secret, "--out", tmp_path / "out")
    assert completed.returncode == 2
    assert json.loads(completed.stdout) == {"tool": "wargraph-day1-diagnostic", "mode": "pack", "verdict": "BLOCKED",
                                            "error": {"type": "FileNotFoundError"}}
    assert "Zqx" not in completed.stdout + completed.stderr
    assert "Traceback" not in completed.stderr


def test_corrupt_feed_blocks_without_traceback(synthetic_pack, tmp_path):
    broken = tmp_path / "broken-pack"
    shutil.copytree(synthetic_pack.root, broken)
    victim = broken / synthetic_pack.feeds[synthetic_pack.series[0].series_id][0]
    victim.write_bytes(b"\x28\xb5\x2f\xfd" + b"not-a-frame" * 10)
    completed = run_cli("--pack", broken, "--out", tmp_path / "out")
    assert completed.returncode == 2
    assert json.loads(completed.stdout)["verdict"] == "BLOCKED"
    assert completed.stderr == ""
    assert scan(completed.stdout, canaries_for(synthetic_pack)) == 0
