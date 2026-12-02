import csv
import json
import shutil

import pytest

import wargraph.diagnostic
from conftest import run_cli
from wargraph.diagnostic import run
from wargraph.index import load_index
from wargraph.synthetic import build_pack


def test_pack_run_is_go_on_every_gate(pack_run):
    completed, _, summary = pack_run
    assert completed.returncode == 0 and summary["verdict"] == "GO"
    failed = [name for name, g in summary["gates"].items() if not g["pass"]]
    assert failed == []
    assert summary["gates"]["series_attempted"]["value"] == 600


def test_synthetic_pack_schedule_is_invented_and_shares_nothing_with_the_starter_index(synthetic_pack, pack_run):
    _, _, summary = pack_run
    assert summary["split"]["series"] == {"train": 420, "dev": 80, "holdout": 90, "promotion": 10}
    assert summary["split"]["cutoff_utc"] == "2029_03_24"
    with open(synthetic_pack.root / "lol" / "series.csv", newline="", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))
    assert {r["scheduled_start"][:4] for r in rows} == {"2028", "2029"}
    events = {r["event"] for r in rows}
    assert {"Apex Spring 2029", "Meridian Split 2029", "Meridian Promotion 2029"} <= events
    real_leagues = ("LEC", "LCS", "LCK", "LTA", "LPL", "MSI", "Worlds")
    assert not [e for e in events if any(word in e.split() for word in real_leagues)]
    with open(synthetic_pack.root / "meta" / "games.csv", newline="", encoding="utf-8") as handle:
        names = {r["team1_name"] for r in csv.DictReader(handle)}
    assert not [n for n in names if any(word.upper() in n.upper().split() for word in real_leagues)]


def test_planted_corruptions_are_counted_and_rejected(pack_run):
    _, _, summary = pack_run
    rejected = summary["ingest"]["draft_rejections"]
    assert rejected["missing_draft"] == 2
    assert rejected["stream_mismatch"] == 3
    assert rejected["sequence_reset"] == 1
    counters = summary["ingest"]["counters"]
    assert counters["duplicate_envelopes_skipped"] >= 10
    assert counters["rolled_back_game_starts"] == 1
    assert counters["reversed_dragons"] == 2
    assert counters["dragon_clock_anchored"] >= 3
    assert counters["games_csv_invalid_session"] >= 1


def test_split_follows_locked_cutoff_and_keeps_promotion_apart(synthetic_pack):
    index = load_index(synthetic_pack.root)
    for entry in index.series:
        if entry.event in ("Apex Spring 2029", "Meridian Split 2029"):
            assert entry.split == "holdout" and entry.scheduled >= "2029-03-24"
        elif "Promotion" in entry.event:
            assert entry.split == "promotion"
        elif entry.season == 2028:
            assert entry.split == "train"
        else:
            assert entry.split == "dev" and entry.scheduled < "2029-03-24"


def test_versioned_rules_detect_a_non_fearless_train_season_event(pack_run):
    _, _, summary = pack_run
    seasons = summary["rules"]["fearless_events_by_season"]
    assert seasons["season_2028"]["standard"] == 1
    assert "standard" not in seasons["season_2029"]
    assert summary["rules"]["first_pick_rule"] == {"season_2028": "blue_first", "season_2029": "first_selection_side_or_order"}
    assert summary["rules"]["atakhan_assumed"] is False


def test_bo5_depth_reports_real_counts_by_game(pack_run):
    _, _, summary = pack_run
    reach = summary["bo5_depth"]["holdout_series_reaching"]
    assert reach["game_1"] >= reach["game_2"] >= reach["game_3"] >= reach["game_4"] >= reach["game_5"]
    assert reach["game_4"] >= 12 and reach["game_5"] >= 4


def flip(games, split):
    for g in games:
        if g.split == split and g.label is not None:
            g.label = (g.label + 1) % 3
    return games


@pytest.fixture(scope="module")
def freeze_runs(synthetic_pack, tmp_path_factory):
    original = wargraph.diagnostic.assemble
    results = {}
    for name in ("plain", "holdout", "dev"):
        def patched(index, feeds, name=name):
            asm = original(index, feeds)
            if name != "plain":
                flip(asm.games, name)
            return asm
        wargraph.diagnostic.assemble = patched
        try:
            results[name] = run(synthetic_pack.root, tmp_path_factory.mktemp(name), "pack")
        finally:
            wargraph.diagnostic.assemble = original
    return results


def test_freeze_hash_ignores_held_out_labels(freeze_runs):
    assert freeze_runs["plain"]["freeze_hash"] == freeze_runs["holdout"]["freeze_hash"]
    assert freeze_runs["plain"]["macro"]["brier_model"] != freeze_runs["holdout"]["macro"]["brier_model"]


def test_freeze_hash_moves_with_dev_labels(freeze_runs):
    assert freeze_runs["plain"]["freeze_hash"] != freeze_runs["dev"]["freeze_hash"]


def test_no_draft_signal_gives_no_go(tmp_path):
    pack = build_pack(tmp_path / "flat", dragon_signal=False)
    completed = run_cli("--pack", pack.root, "--out", tmp_path / "out")
    summary = json.loads(completed.stdout)
    assert completed.returncode == 1 and summary["verdict"] == "NO-GO"
    assert summary["gates"]["macro_brier_delta"]["pass"] is False
    assert summary["gates"]["canonical_draft_rate"]["pass"] is True
    assert summary["gates"]["dragon_label_rate"]["pass"] is True


def test_thin_lcs_holdout_gives_no_go(synthetic_pack, tmp_path):
    thin = tmp_path / "thin"
    shutil.copytree(synthetic_pack.root, thin)
    path = thin / "lol" / "series.csv"
    with open(path, newline="", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))
    kept = [r for r in rows if r["event"] != "Meridian Split 2029"]
    with open(path, "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(kept)
    completed = run_cli("--pack", thin, "--out", tmp_path / "out")
    summary = json.loads(completed.stdout)
    assert completed.returncode == 1
    assert summary["gates"]["holdout_lcs_series"]["pass"] is False
    assert summary["gates"]["series_attempted"]["pass"] is False


def test_self_test_mode_runs_canary_scan(tmp_path):
    completed = run_cli("--synthetic-self-test", "--out", tmp_path)
    summary = json.loads(completed.stdout)
    assert completed.returncode == 0
    assert summary["self_test"]["canary_hits"] == 0 and summary["self_test"]["canaries_checked"] > 5_000


def test_missing_dev_data_gives_clean_no_go_not_blocked(synthetic_pack, tmp_path):
    no_dev = tmp_path / "no-dev"
    shutil.copytree(synthetic_pack.root, no_dev)
    path = no_dev / "lol" / "series.csv"
    with open(path, newline="", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))
    kept = [r for r in rows if r["event"] not in ("Apex Winter 2029", "Meridian Opening 2029")]
    with open(path, "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(kept)
    completed = run_cli("--pack", no_dev, "--out", tmp_path / "out")
    summary = json.loads(completed.stdout)
    assert completed.returncode == 1 and summary["verdict"] == "NO-GO"
    assert summary["gates"]["models_fitted"]["pass"] is False
    assert summary["fit"]["dev_games"] == 0
    assert summary["ingest"]["counters"]["full_states"] > 0


def test_realistic_feed_layouts_are_exercised(pack_run):
    _, _, summary = pack_run
    counters = summary["ingest"]["counters"]
    assert counters["draft_events_before_game_start"] > 5_000
    assert counters["game_by_open_state_game"] > 0
    assert counters["events_outside_game"] <= 20


def test_blank_games_csv_flags_do_not_drop_games(synthetic_pack, tmp_path):
    blank = tmp_path / "blank-flags"
    shutil.copytree(synthetic_pack.root, blank)
    path = blank / "meta" / "games.csv"
    with open(path, newline="", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))
    blanked = 0
    for row in rows:
        if row["session_valid"] == "true":
            row["session_valid"] = ""
            blanked += 1
        row["finished"] = "True"
    with open(path, "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    index = load_index(blank)
    rows_by_flag = [g for games in index.games.values() for g in games]
    assert blanked > 1_000 and sum(g.session_valid is None for g in rows_by_flag) == blanked
    assert all(g.finished is True for g in rows_by_flag)
    completed = run_cli("--pack", blank, "--out", tmp_path / "out")
    summary = json.loads(completed.stdout)
    assert summary["ingest"]["candidate_finished_games"] >= blanked
    assert summary["ingest"]["counters"]["games_csv_session_valid_blank"] >= 0.95 * blanked
