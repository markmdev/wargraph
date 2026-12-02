import copy
import json
import subprocess
import sys

import pytest

from conftest import ENGINE
from wargraph.canary import canaries_for, scan
from wargraph.cards import CARD_IDS, HYPERPARAMETER_KEYS, CardError, find_keys, scorecard, verified_payload

BAND_KEYS = frozenset({"n_band", "rate_band", "gap_ci95_pp_band"})
REPO = ENGINE.parent


def cards_cli(*args):
    return subprocess.run([sys.executable, "-m", "wargraph.cli", "cards", *map(str, args)], cwd=ENGINE,
                          capture_output=True, text=True, timeout=120)


def write(path, summary):
    path.write_text(json.dumps(summary))
    return path


def test_scorecard_carries_no_bands_and_no_hyperparameters(pack_run):
    _, _, summary = pack_run
    card = scorecard(summary, "real_pack")
    assert find_keys(card, BAND_KEYS) == []
    assert find_keys(card, HYPERPARAMETER_KEYS) == []
    text = json.dumps(card)
    for arm in summary["coach_fork"]["arms"].values():
        assert arm["n_band"] not in text and arm["rate_band"] not in text
    assert card["coach_fork"]["arms"]["blue_tempo_edge"]["pass"] is True


def test_verified_payload_has_the_scorecard_and_exactly_the_six_fixed_cards(pack_run):
    _, _, summary = pack_run
    payload = verified_payload(summary, "real_pack")
    assert set(payload) == {"schema", "provenance", "cohort", "freeze_hash", "scorecard", "cards"}
    assert payload["provenance"] == payload["scorecard"]["provenance"] == "real_pack"
    assert [c["id"] for c in payload["cards"]] == list(CARD_IDS)
    assert find_keys(payload, HYPERPARAMETER_KEYS) == []
    for card in payload["cards"]:
        assert set(card) == {"id", "kicker", "title", "headline", "figures", "limits"}
        assert all(isinstance(f["label"], str) and isinstance(f["value"], str) for f in card["figures"])


def test_verified_payload_carries_no_pack_canaries(synthetic_pack, pack_run):
    _, _, summary = pack_run
    text = json.dumps(verified_payload(summary, "real_pack"), ensure_ascii=False)
    assert scan(text, canaries_for(synthetic_pack)) == 0


def test_provenance_is_explicit_and_a_synthetic_run_can_never_be_labelled_real(pack_run):
    _, _, summary = pack_run
    with pytest.raises(CardError):
        scorecard(summary, "pack")
    synthetic = dict(summary, mode="synthetic")
    with pytest.raises(CardError):
        verified_payload(synthetic, "real_pack")
    assert scorecard(synthetic, "synthetic")["provenance"] == "synthetic"
    assert "synthetic" in verified_payload(summary, "synthetic")["cohort"]


def test_gold_coverage_shows_the_real_numerator(pack_run):
    _, _, summary = pack_run
    partial = copy.deepcopy(summary)
    partial["gold_14m"].update(eligible_holdout_games=200, fresh_same_clock_rate=0.93)
    card = next(c for c in verified_payload(partial, "real_pack")["cards"] if c["id"] == "gold-14m")
    assert "186/200" in card["headline"]["label"]
    assert "every" not in card["title"]
    assert scorecard(partial, "real_pack")["gold_14m"]["fresh"] == 186


def test_depth_card_counts_the_gates_actually_missed(pack_run):
    _, _, summary = pack_run
    missed = copy.deepcopy(summary)
    missed["gates"]["bo5_reach_game_4"].update(value=10, threshold=12, **{"pass": False})
    missed["bo5_depth"]["holdout_series_reaching"]["game_4"] = 10
    missed["verdict"] = "NO-GO"
    only = " ".join(next(c for c in verified_payload(missed, "real_pack")["cards"] if c["id"] == "bo5-depth")["limits"])
    assert "10 held-out contiguous scored series reached Game 4 (bar: 12)" in only
    assert "the one gate this run missed" in only and "NO-GO for late-series validation" in only
    missed["gates"]["wall_minutes"]["pass"] = False
    two = " ".join(next(c for c in verified_payload(missed, "real_pack")["cards"] if c["id"] == "bo5-depth")["limits"])
    assert "one of 2 missed gates" in two and "late-series validation" not in two


def test_pick_card_names_the_offline_model_not_a_live_policy(pack_run):
    _, _, summary = pack_run
    card = next(c for c in verified_payload(summary, "real_pack")["cards"] if c["id"] == "opponent-pick")
    assert "live" not in card["title"].lower() and "offline" in card["title"].lower()


def test_a_local_only_fork_yields_no_verified_file(tmp_path, pack_run):
    _, _, summary = pack_run
    held = copy.deepcopy(summary)
    held["coach_fork"]["status"] = "local_only"
    for arm in held["coach_fork"]["arms"].values():
        arm.pop("n_band")
        arm.pop("rate_band")
    with pytest.raises(CardError):
        verified_payload(held, "real_pack")
    done = cards_cli("--summary", write(tmp_path / "s.json", held), "--provenance", "real_pack", "--out", tmp_path / "v.json")
    assert done.returncode == 1
    assert "Traceback" not in done.stderr
    assert not (tmp_path / "v.json").exists()


def test_a_row_shaped_string_is_refused(tmp_path, pack_run):
    _, _, summary = pack_run
    leaky = copy.deepcopy(summary)
    leaky["coach_fork"]["arms"]["blue_tempo_edge"]["rate_band"] = "Team Zeta took it at 13:42"
    with pytest.raises(CardError):
        verified_payload(leaky, "real_pack")
    done = cards_cli("--summary", write(tmp_path / "s.json", leaky), "--provenance", "real_pack", "--out", tmp_path / "v.json")
    assert done.returncode == 1 and not (tmp_path / "v.json").exists()


def test_bands_wider_or_narrower_than_the_floor_are_refused(pack_run):
    _, _, summary = pack_run
    wide = copy.deepcopy(summary)
    wide["coach_fork"]["arms"]["red_tempo_edge"]["n_band"] = "100-149"
    with pytest.raises(CardError):
        verified_payload(wide, "real_pack")


def test_cards_cli_refuses_to_write_inside_the_repo(tmp_path, pack_run):
    _, out, _ = pack_run
    target = REPO / "web" / "src" / "data" / "leak-probe.json"
    done = cards_cli("--summary", out / "gate_summary.json", "--provenance", "real_pack", "--out", target)
    assert done.returncode == 2 and "outside the repository" in done.stderr
    assert not target.exists()


def test_cards_cli_runs_end_to_end_on_a_pack_summary(tmp_path, pack_run):
    _, out, _ = pack_run
    done = cards_cli("--summary", out / "gate_summary.json", "--provenance", "real_pack", "--out", tmp_path / "private" / "v.json")
    assert done.returncode == 0, done.stderr
    payload = json.loads((tmp_path / "private" / "v.json").read_text())
    card = payload["scorecard"]
    assert card["verdict"] == "GO" and card["failed_gates"] == []
    assert card["bo5_depth"]["reaching"][0] >= card["bo5_depth"]["reaching"][4]
    assert [c["id"] for c in payload["cards"]] == list(CARD_IDS)
    assert payload["freeze_hash"] == card["freeze_hash"]


def test_committed_public_results_are_the_synthetic_demo_run(tmp_path):
    done = subprocess.run([sys.executable, "-m", "wargraph.cli", "demo", "--out", tmp_path / "results.json"], cwd=ENGINE,
                          capture_output=True, text=True, timeout=900)
    assert done.returncode == 0, done.stderr
    fresh = json.loads((tmp_path / "results.json").read_text())
    committed = json.loads((REPO / "web" / "src" / "data" / "results.json").read_text())
    assert fresh["provenance"] == "synthetic"
    assert without_machine_resources(committed) == without_machine_resources(fresh)


def without_machine_resources(card):
    card = copy.deepcopy(card)
    for key in ("wall_seconds", "peak_rss_gib", "disk_gib", "workers"):
        card["ingest"].pop(key)
    card["gates"] = [g for g in card["gates"] if g["id"] not in ("wall_minutes", "peak_rss_gib", "disk_gib")]
    return card
