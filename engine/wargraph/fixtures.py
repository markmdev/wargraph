from __future__ import annotations

import copy
import json
import random
from collections import Counter
from datetime import datetime, timezone

from .draft import SeriesGame, canonicalize, check_series, choice_outcome, first_selection, legal_set
from .feed import CUT_SECONDS, GameRecord, LolFeedParser
from .games import dragon_label, gold_at_cut
from .synthetic import FeedWriter, build_world, plan_series

FIXTURE_SEED = 4242


class Lab:
    def __init__(self):
        self.rng = random.Random(FIXTURE_SEED)
        self.world = build_world(self.rng)
        self.names = {c.cid: c.name.lower() for c in self.world.champions}
        self.role = {c.cid: c.role for c in self.world.champions}
        self.teams = sorted(t for t, team in self.world.teams.items() if team.league == "lec")[:2]

    def plan(self, season: int = 2026, best_of: int = 5, seed: int = 1):
        rng = random.Random(seed)
        when = datetime(season, 5, 10, 17, tzinfo=timezone.utc)
        event = "LEC - Spring 2026" if season == 2026 else "LEC - Spring 2025"
        return plan_series(rng, self.world, f"91{seed:05d}", event, "lec", when, best_of, *self.teams)

    def parse(self, plan, mutate=None):
        lines = FeedWriter(plan, self.world, random.Random(5)).write()
        if mutate is not None:
            lines = mutate(lines)
        return LolFeedParser(Counter()).parse(json.dumps(line).encode() for line in lines)

    def checks(self, feed, season: int = 2026):
        records = sorted((r for r in feed.games.values() if not r.rolled_back and r.number), key=lambda r: r.number)
        return [(r, canonicalize(r, season, self.names)) for r in records]

    def series(self, feed, season: int = 2026, best_of: int | None = 5):
        wrapped = []
        for record, check in self.checks(feed, season):
            wrapped.append(SeriesGame(record.number, check.draft, record.winner, check.reason or record.rejected))
        return check_series(wrapped, True, best_of), wrapped


_LAB: Lab | None = None


def lab() -> Lab:
    global _LAB
    if _LAB is None:
        _LAB = Lab()
    return _LAB


def case_clean_series_accepted():
    plan = lab().plan()
    legality, games = lab().series(lab().parse(plan))
    return len(games) == len(plan.games) >= 3 and all(g.reason is None and g.draft is not None for g in games)


def case_abandoned_draft_rejected():
    plan = lab().plan(seed=2)
    plan.games[0].variant.add("missing_draft")
    (record, check), *_ = lab().checks(lab().parse(plan))
    return check.draft is None and check.reason == "missing_draft"


def case_remade_lobby_with_reversals_accepted():
    from .synthetic import reversed_lobby
    plan = lab().plan(seed=3)
    plan.games[0].variant.add("remade_lobby")
    plan.games[0].discarded = reversed_lobby(plan.games[0])
    (record, check), *_ = lab().checks(lab().parse(plan))
    return check.draft is not None and check.stream_compared and record.stream_draft[0][1] == plan.games[0].steps[0][1]


def case_discarded_lobby_kept_rejected():
    from .synthetic import reversed_lobby
    plan = lab().plan(seed=4)
    plan.games[0].variant.add("keeps_discarded_lobby")
    plan.games[0].discarded = reversed_lobby(plan.games[0])
    (record, check), *_ = lab().checks(lab().parse(plan))
    return check.draft is None and check.reason == "stream_mismatch"


def case_swapped_bans_rejected():
    plan = lab().plan(seed=5)
    plan.games[0].variant.add("swapped_bans")
    feed = lab().parse(plan, mutate=lambda lines: [e for e in lines if not any("character" in ev["type"] for ev in e["events"])])
    (record, check), *_ = lab().checks(feed)
    return check.draft is None and check.reason == "order"


def case_missing_action_rejected():
    plan = lab().plan(seed=6)
    plan.games[0].variant.add("nineteen_actions")
    feed = lab().parse(plan, mutate=lambda lines: [e for e in lines if not any("character" in ev["type"] for ev in e["events"])])
    (record, check), *_ = lab().checks(feed)
    return check.draft is None and check.reason == "incomplete"


def case_draft_order_versioned_by_season():
    plan_2026 = lab().plan(seed=7)
    game = plan_2026.games[0]
    red_first = [(k, game.red if t == game.blue else game.blue, c) for k, t, c in game.steps] if game.first == game.blue else game.steps
    game.steps = red_first
    game.first = game.red
    (r26, c26), *_ = lab().checks(lab().parse(plan_2026), season=2026)
    (r25, c25), *_ = lab().checks(lab().parse(plan_2026), season=2025)
    return c26.draft is not None and c26.draft.first == game.red and c25.draft is None and c25.reason == "first_pick_side"


def case_fearless_locks_opponent_picks():
    plan = lab().plan(seed=8)
    g1, g2 = plan.games[0], plan.games[1]
    team = g2.steps[6][1]
    opponent_pick = next(c for k, t, c in g1.steps if k == "pick" and t != team and lab().role[c] == lab().role[g2.steps[6][2]])
    g2.steps[6] = ("pick", team, opponent_pick)
    _, games = lab().series(lab().parse(plan))
    return games[1].reason == "fearless_violation" and games[1].draft is not None


def case_fearless_locks_own_picks():
    plan = lab().plan(seed=9)
    g1, g2 = plan.games[0], plan.games[1]
    team = g2.steps[6][1]
    own_pick = next(c for k, t, c in g1.steps if k == "pick" and t == team and lab().role[c] == lab().role[g2.steps[6][2]])
    g2.steps[6] = ("pick", team, own_pick)
    _, games = lab().series(lab().parse(plan))
    return games[1].reason == "fearless_violation"


def case_current_game_ban_does_not_carry():
    plan = lab().plan(seed=10)
    g1, g2 = plan.games[0], plan.games[1]
    g2_champs = {c for _, _, c in g2.steps}
    g1_picks = {c for k, _, c in g1.steps if k == "pick"}
    for i, (kind, team, cid) in enumerate(g2.steps):
        if kind != "pick":
            continue
        options = [c for k, _, c in g1.steps if k == "ban" and lab().role[c] == lab().role[cid] and c not in g2_champs and c not in g1_picks]
        if options:
            g2.steps[i] = (kind, team, options[0])
            break
    else:
        raise LookupError("no transferable ban")
    _, games = lab().series(lab().parse(plan))
    draft1 = games[0].draft
    legal_g2 = legal_set({s.champion for s in draft1.steps} | {"x"}, set(draft1.picks()), [])
    return games[1].reason is None and set(draft1.bans()) <= legal_g2 and not (set(draft1.picks()) & legal_g2)


def case_series_stops_at_three_wins():
    a, b = "team_a", "team_b"
    games = [SeriesGame(n, object.__new__(_Draft), a, None) for n in range(1, 5)]
    for g in games:
        g.draft.p = {f"c{g.number}{i}" for i in range(10)}
    legality = check_series(games, True, 5)
    bo3 = [SeriesGame(n, object.__new__(_Draft), b, None) for n in range(1, 4)]
    for g in bo3:
        g.draft.p = {f"d{g.number}{i}" for i in range(10)}
    check_series(bo3, True, 3)
    return (games[3].reason == "past_termination" and all(g.reason is None for g in games[:3])
            and bo3[2].reason == "past_termination" and legality.illegal == {"past_termination": 1})


class _Draft:
    p: set
    blue = "team_a"
    red = "team_b"
    first = "team_a"

    def picks(self, team=None):
        return sorted(self.p)


def case_first_selection_versioned():
    games = [SeriesGame(n, object.__new__(_Draft), w, None) for n, w in ((1, "team_a"), (2, "team_b"), (3, "team_b"))]
    for g in games:
        g.draft.p = set()
    first_selection(games)
    unknown_g1 = games[0].entitlement == "unknown"
    prior_loser = games[1].entitlement == "team_b" and games[2].entitlement == "team_a"
    outcome = choice_outcome(games[1])
    exception = [SeriesGame(n, object.__new__(_Draft), "team_a", None) for n in (1, 2)]
    for g in exception:
        g.draft.p = set()
    first_selection(exception, exceptions={2: "both"})
    return (unknown_g1 and prior_loser and outcome["holder"] == "known" and outcome["side"] == "red"
            and choice_outcome(games[0])["holder"] == "unknown" and choice_outcome(exception[1])["holder"] == "exception_both")


def case_sequence_reset_rejects_game():
    plan = lab().plan(seed=11)
    plan.games[1].variant.add("sequence_reset")
    feed = lab().parse(plan)
    records = {r.number: r for r in feed.games.values() if r.number}
    return records[2].rejected == "sequence_reset" and records[1].rejected is None and feed.counters["sequence_resets"] >= 1


def case_duplicate_replay_skipped():
    plan = lab().plan(seed=12)
    plan.variant.add("duplicate_replay")
    feed = lab().parse(plan)
    checks = lab().checks(feed)
    return feed.counters["duplicate_envelopes_skipped"] >= 10 and all(c.draft is not None for _, c in checks)


def case_cross_session_merge_rejected():
    plan = lab().plan(seed=13)

    def split_session(lines):
        target = plan.games[1].game_id
        cut = next(i for i, e in enumerate(lines) if any(ev["type"] == "team-picked-character" and ev["seriesState"]["games"][0]["id"] == target for ev in e["events"]))
        restart = copy.deepcopy(lines[0])
        restart["id"] = "restart-envelope"
        restart["events"][0]["id"] = "restart-event"
        return lines[:cut] + [restart] + lines[cut:]

    feed = lab().parse(plan, mutate=split_session)
    target = plan.games[1].game_id
    accepted = [r for (s, gid), r in feed.games.items() if gid == target and r.finished and not r.rejected and not r.rolled_back]
    return not accepted


def case_rolled_back_game_dropped():
    plan = lab().plan(seed=14)
    plan.games[0].variant.add("rolled_back_attempt")
    feed = lab().parse(plan)
    ghosts = [r for r in feed.games.values() if r.game_id.endswith("-abandoned")]
    return len(ghosts) == 1 and ghosts[0].rolled_back and feed.counters["rolled_back_game_starts"] == 1


def case_roster_mismatch_rejected():
    plan = lab().plan(seed=15)
    feed = lab().parse(plan, mutate=lambda lines: [e for e in lines if not any("character" in ev["type"] for ev in e["events"])])
    record = sorted(feed.games.values(), key=lambda r: r.number)[0]
    team = next(iter(record.played))
    record.played[team] = list(reversed(record.played[team]))[:4] + [record.played[team][0][:1] + ("zzz",)]
    check = canonicalize(record, 2026, lab().names)
    return check.draft is None and check.reason == "roster_mismatch"


def _dragon_record(dragons, final_clock=1800.0):
    record = GameRecord("g", 1, 0)
    record.dragons = dragons
    record.final_clock = final_clock
    record.finished = True
    return record


def case_dragon_labels():
    sides = {"tb": "blue", "tr": "red"}
    return all([
        dragon_label(_dragon_record([(CUT_SECONDS - 1, "tb", False, None)]), sides) == (0, "dragon_by_cut"),
        dragon_label(_dragon_record([(CUT_SECONDS, "tr", False, None)]), sides) == (1, "dragon_by_cut"),
        dragon_label(_dragon_record([(CUT_SECONDS + 1, "tb", False, None)]), sides) == (2, "first_dragon_after_cut"),
        dragon_label(_dragon_record([]), sides) == (2, "no_dragon_by_cut"),
        dragon_label(_dragon_record([(500, "tb", True, None), (503, "tr", False, None)]), sides) == (1, "dragon_by_cut"),
        dragon_label(_dragon_record([(None, "tb", False, None)]), sides) == (None, "dragon_clock_unknown"),
        dragon_label(_dragon_record([(None, "tb", False, None), (800, "tr", False, None)]), sides) == (0, "dragon_by_cut"),
        dragon_label(_dragon_record([(600, None, False, None)]), sides) == (None, "dragon_team_unknown"),
        dragon_label(_dragon_record([], final_clock=None), sides)[0] is None,
    ])


def case_dragon_clock_anchor_and_reversal_in_feed():
    plan = lab().plan(seed=16)
    plan.games[0].variant.update({"dragon_without_clock", "reversed_dragon"})
    feed = lab().parse(plan)
    record = sorted(feed.games.values(), key=lambda r: r.number)[0]
    first = plan.games[0].dragons[0]
    live = [d for d in record.dragons if not d[2]]
    anchored = feed.counters["dragon_clock.anchored"] >= 1
    other = plan.games[0].red if first[1] == plan.games[0].blue else plan.games[0].blue
    return anchored and record.player_team.get(live[0][3]) == other and feed.counters["reversed_dragons"] == 1


def case_wallet_is_not_earned_gold():
    record = GameRecord("g", 1, 0)
    parser = LolFeedParser(Counter())
    for seconds, wallet in ((780, 1500), (810, 300), (840, 900)):
        state = {"teams": [{"id": t, "players": [{"id": f"{t}{i}", "money": wallet} for i in range(5)]} for t in ("a", "b")]}
        parser.observe_gold(record, state, seconds)
    earned = GameRecord("h", 1, 0)
    for seconds, value in ((780, 9000), (810, 9400), (840, 9900)):
        state = {"teams": [{"id": t, "totalMoneyEarned": value} for t in ("a", "b")]}
        parser.observe_gold(earned, state, seconds)
    cut, cumulative = gold_at_cut(earned)
    return record.gold_field is None and gold_at_cut(record) == (None, False) and cumulative and cut is not None and cut["seconds"] == 840


def case_locks_unknown_after_rejected_game():
    plan = lab().plan(seed=17)
    plan.games[0].variant.add("missing_draft")
    _, games = lab().series(lab().parse(plan))
    return games[0].draft is None and all(g.reason in ("locks_unknown", "past_termination") for g in games[1:])


def _all_canonical(feed, plan) -> bool:
    checks = lab().checks(feed)
    return len(checks) == len(plan.games) and all(c.draft is not None and r.finished for r, c in checks)


def case_final_state_without_event_markers_is_captured():
    plan = lab().plan(seed=18)
    plan.variant.add("unmarked_full_state")
    feed = lab().parse(plan, mutate=lambda lines: [e for e in lines if not any("character" in ev["type"] for ev in e["events"])])
    return _all_canonical(feed, plan)


def case_new_session_does_not_overwrite_previous_final_state():
    plan = lab().plan(seed=19)
    plan.variant.add("second_invalid_session")

    def full_feed_starts(lines):
        for envelope in lines:
            for ev in envelope["events"]:
                if ev["type"] == "grid-started-feed":
                    ev["includesFullState"] = True
                    ev["seriesState"] = {"id": plan.series_id, "games": [], "teams": []}
        return lines

    feed = lab().parse(plan, mutate=full_feed_starts)
    first = [r for (session, _), r in feed.games.items() if session == 1]
    return (len(first) == len(plan.games) and all(r.draft_actions and r.sides for r in first)
            and feed.session_valid.get(2) is False)


def case_bo5_drafts_before_game_start_with_multi_game_states():
    plan = lab().plan(seed=24)
    plan.variant.update({"draft_before_start", "multi_game_partials"})
    feed = lab().parse(plan)
    checks = lab().checks(feed)
    labels = [dragon_label(r, r.sides)[0] for r, _ in checks]
    return (_all_canonical(feed, plan) and len(plan.games) == 5 and all(c.stream_compared for _, c in checks)
            and feed.counters["draft_events_before_game_start"] == 20 * len(plan.games)
            and feed.counters["events_outside_game"] == 0 and None not in labels)


def case_dragon_team_resolved_from_final_roster():
    plan = lab().plan(seed=21)

    def final_rosters_only(lines):
        for envelope in lines:
            for ev in envelope["events"]:
                if ev["type"] in ("series-ended-game", "team-won-series"):
                    continue
                for game in (ev.get("seriesState") or {}).get("games") or []:
                    for team in game.get("teams") or []:
                        team.pop("players", None)
        return lines

    feed = lab().parse(plan, mutate=final_rosters_only)
    checks = lab().checks(feed)
    return _all_canonical(feed, plan) and all(dragon_label(r, r.sides)[0] is not None for r, _ in checks)


CASES = {name[5:]: fn for name, fn in globals().items() if name.startswith("case_")}


def run_fixture_suite() -> dict:
    results = {}
    for name, fn in CASES.items():
        results[name] = bool(fn())
    return {"total": len(results), "passed": sum(results.values()), "cases": results}
