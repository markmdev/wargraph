import pytest

import wargraph.draft
import wargraph.feed
import wargraph.fixtures
import wargraph.games
from wargraph.fixtures import CASES, run_fixture_suite


@pytest.mark.parametrize("name", sorted(CASES))
def test_fixture_passes(name):
    assert CASES[name]() is True


def failing_cases() -> set:
    wargraph.fixtures._LAB = None
    result = run_fixture_suite()
    return {name for name, ok in result["cases"].items() if not ok}


def test_suite_catches_dropped_fearless_locks(monkeypatch):
    original = wargraph.fixtures.check_series
    monkeypatch.setattr(wargraph.fixtures, "check_series", lambda games, fearless, best_of: original(games, False, best_of))
    assert {"fearless_locks_opponent_picks", "fearless_locks_own_picks"} <= failing_cases()


def test_suite_catches_missing_series_termination(monkeypatch):
    original = wargraph.fixtures.check_series
    monkeypatch.setattr(wargraph.fixtures, "check_series", lambda games, fearless, best_of: original(games, fearless, 99))
    assert "series_stops_at_three_wins" in failing_cases()


def test_suite_catches_bans_carried_into_next_game(monkeypatch):
    original = wargraph.fixtures.legal_set
    monkeypatch.setattr(wargraph.fixtures, "legal_set", lambda universe, locked, so_far: original(universe, locked, so_far) - {c for c in universe if c != "x"})
    assert "current_game_ban_does_not_carry" in failing_cases()


def test_suite_catches_unversioned_draft_order(monkeypatch):
    rules = dict(wargraph.draft.SEASON_RULES)
    rules[2025] = wargraph.draft.SeasonRules(first_pick_side=None, fearless="verify_from_drafts", first_selection=False)
    monkeypatch.setattr(wargraph.draft, "SEASON_RULES", rules)
    assert "draft_order_versioned_by_season" in failing_cases()


def test_suite_catches_wrong_dragon_cutoff(monkeypatch):
    monkeypatch.setattr(wargraph.games, "CUT_SECONDS", 900)
    assert "dragon_labels" in failing_cases()


def test_suite_catches_ignored_sequence_resets(monkeypatch):
    monkeypatch.setattr(wargraph.feed, "SEQ", __import__("re").compile(rb"(?!)"))
    assert "sequence_reset_rejects_game" in failing_cases()


def test_suite_catches_skipped_stream_comparison(monkeypatch):
    original = wargraph.fixtures.canonicalize

    def lenient(record, season, names):
        record.stream_draft = []
        return original(record, season, names)

    monkeypatch.setattr(wargraph.fixtures, "canonicalize", lenient)
    assert "discarded_lobby_kept_rejected" in failing_cases()


def test_suite_catches_single_game_only_attribution(monkeypatch):
    original = wargraph.feed.LolFeedParser.game_for

    def single_only(self, event):
        games = (event.get("seriesState") or {}).get("games") or []
        target = event.get("target") or {}
        if len(games) > 1 and target.get("type") != "game":
            return self.current
        return original(self, event)

    monkeypatch.setattr(wargraph.feed.LolFeedParser, "game_for", single_only)
    assert "bo5_drafts_before_game_start_with_multi_game_states" in failing_cases()


def test_pack_run_reports_every_fixture(pack_run):
    _, _, summary = pack_run
    fixtures = summary["fixtures"]
    assert fixtures["total"] == len(CASES) == fixtures["passed"]
    assert summary["gates"]["zero_accepted_illegal_drafts"]["value"] == 0
