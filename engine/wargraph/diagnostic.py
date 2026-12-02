from __future__ import annotations

import hashlib
import json
import os
import resource
import sys
import time
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from .draft import rules_for
from .feed import parse_series
from .fixtures import run_fixture_suite
from .games import CLASSES, GameData, assemble
from .index import load_index
from .macro import fit_macro, score_macro
from .policy import TOP_K, equal_series, fit_policy, score_policy, series_accuracy, top_k, universe_of
from .release import Unit, release_arms, round_outwards
from .stats import BOOTSTRAP_DRAWS, BOOTSTRAP_SEED, cluster_bootstrap_rate_difference, multiclass_brier, \
    paired_series_bootstrap

GIB = 1024 ** 3
LIMITS = {"disk_gib": 2.5, "rss_gib": 6.0, "wall_minutes": 30.0}
BARS = {"canonical_draft": 0.95, "dragon_label": 0.90, "holdout_games": 180, "holdout_series": 60,
        "holdout_lcs_series": 20, "top5_lift": 0.05, "brier_delta": 0.010, "bo5_g4_plus": 12, "bo5_g5": 4,
        "late_examples": 2, "gold_fresh": 0.90}
MIN_FIT = {"train": 100, "dev": 30}
WORKERS = max(1, min(6, (os.cpu_count() or 2) - 2))
REPORTED_COUNTERS = (
    "series_missing_feed", "games_csv_unfinished", "games_csv_invalid_session", "feed_games_not_indexed",
    "games_csv_finished_true", "games_csv_finished_false", "games_csv_finished_blank", "games_csv_session_valid_true",
    "games_csv_session_valid_false", "games_csv_session_valid_blank", "games_csv_rows_without_feed_game",
    "feed.envelopes", "feed.envelopes_parsed", "feed.duplicate_envelopes_skipped", "feed.duplicate_events_skipped",
    "feed.conflicting_event_ids", "feed.sequence_resets", "feed.sequence_repeats", "feed.events_after_sequence_reset",
    "feed.cross_session_events", "feed.rolled_back_game_starts", "feed.games_restarted_in_session",
    "feed.games_without_start_event", "feed.reversed_draft_actions", "feed.reversed_dragons", "feed.dragon_events",
    "feed.dragon_clock.direct", "feed.dragon_clock.anchored", "feed.dragon_clock.stale", "feed.clock_observations",
    "feed.format_seen", "feed.events_outside_game", "feed.events.team-picked-character",
    "feed.events.team-banned-character", "feed.events.player-completed-slayDragon", "feed.events.series-started-game",
    "feed.events.series-ended-game", "feed.events.team-won-game", "feed.full_states", "feed.games_seen_in_state_first",
    "feed.games_only_in_final_state", "feed.draft_events_before_game_start", "feed.game_by_target",
    "feed.game_by_single_state_game", "feed.game_by_open_state_game", "feed.game_by_current",
)


def key_name(name: str) -> str:
    return name.replace("feed.events.", "ev_").replace("feed.", "").replace(".", "_").replace("-", "_").lower()


def rate(numerator: int, denominator: int) -> float | None:
    return round(numerator / denominator, 4) if denominator else None


def gate(value, threshold, passed: bool) -> dict:
    return {"value": value, "threshold": threshold, "pass": bool(passed)}


def peak_rss_gib() -> float:
    scale = 1 if sys.platform == "darwin" else 1024
    own = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * scale
    child = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss * scale
    return (own + WORKERS * child) / GIB


def dir_bytes(path: Path) -> int:
    return sum(p.stat().st_size for p in path.rglob("*") if p.is_file())


def parse_one(path: str):
    feed = parse_series(Path(path))
    for record in feed.games.values():
        record.anchor = None
        record.gold_obs = {}
    return feed


def parse_all(pack: Path, entries) -> dict:
    jobs = {e.series_id: pack / e.feed for e in entries if e.feed and (pack / e.feed).is_file()}
    feeds = {}
    with ProcessPoolExecutor(max_workers=WORKERS) as pool:
        for sid, feed in zip(jobs, pool.map(parse_one, [str(p) for p in jobs.values()], chunksize=4)):
            feeds[sid] = feed
    return feeds


def independent_legality(games: list[GameData]) -> int:
    accepted_illegal = 0
    by_series = defaultdict(list)
    for g in games:
        by_series[g.series_id].append(g)
    for series in by_series.values():
        picked: set = set()
        wins = Counter()
        for g in sorted(series, key=lambda g: g.number):
            if g.clean:
                champs = [s.champion for s in g.draft.steps]
                if len(set(champs)) != 20 or (g.fearless and set(g.draft.picks()) & picked):
                    accepted_illegal += 1
                if wins and max(wins.values()) >= 3:
                    accepted_illegal += 1
                picked |= set(g.draft.picks())
            if g.winner:
                wins[g.winner] += 1
    return accepted_illegal


def bo5_depth(holdout: list[GameData]) -> tuple[dict, list]:
    by_series = defaultdict(list)
    for g in holdout:
        by_series[g.series_id].append(g)
    reach = Counter()
    raw = Counter()
    deep = []
    for sid, series in by_series.items():
        series.sort(key=lambda g: g.number)
        raw[max(g.number for g in series)] += 1
        n = 0
        for g in series:
            if g.number == n + 1 and g.scored:
                n += 1
            else:
                break
        for k in range(1, n + 1):
            reach[k] += 1
        if n >= 4:
            deep.append((series[0].order, sid))
    counts = {f"game_{k}": reach[k] for k in range(1, 6)}
    counts.update({f"raw_series_ending_at_game_{k}": raw[k] for k in range(1, 6)})
    return counts, [sid for _, sid in sorted(deep)]


def late_examples(series_ids: list, holdout: list[GameData], policy_score, macro_score) -> list:
    examples = []
    model_by_game = defaultdict(list)
    for step, scores in zip(policy_score.steps, policy_score.model_scores):
        model_by_game[step.game_id].append((step, scores))
    macro_by_game = {g.game_id: i for i, g in enumerate(macro_score.games)}
    for sid in series_ids:
        games = sorted([g for g in holdout if g.series_id == sid], key=lambda g: g.number)
        late = games[-1]
        steps = model_by_game.get(late.game_id) or []
        if not steps or late.game_id not in macro_by_game:
            continue
        i = macro_by_game[late.game_id]
        prior_picks = set()
        for g in games[:-1]:
            prior_picks |= set(g.draft.picks())
        verified = prior_picks == set(late.locked_before) and not (set(late.draft.picks()) & prior_picks)
        examples.append({
            "series_id": sid, "game_ids": [g.game_id for g in games], "late_game_number": late.number,
            "locked_before_late_game": sorted(late.locked_before),
            "late_game_draft": [[s.kind, s.team, s.champion] for s in late.draft.steps],
            "policy_steps": [{"step": st.step, "team": st.team, "hit": bool(st.chosen is not None and st.chosen in top_k(sc, st.legal))}
                             for st, sc in steps],
            "first_dragon_label": CLASSES[late.label],
            "baseline_probs": [round(float(p), 4) for p in macro_score.base_p[i]],
            "model_probs": [round(float(p), 4) for p in macro_score.model_p[i]],
            "fearless_locks_verified": bool(verified),
        })
        if len(examples) == 2:
            break
    return examples


def fork_arms(macro_score, frozen_threshold: float) -> dict:
    arms = {"blue_tempo_edge": [], "red_tempo_edge": []}
    for g, gap in zip(macro_score.games, macro_score.gaps):
        name = "blue_tempo_edge" if gap >= frozen_threshold else "red_tempo_edge"
        arms[name].append(Unit((g.series_id, g.game_id), g.series_id, g.draft.red, g.label == 0))
    return arms


def fork_release(macro_score, frozen_threshold: float) -> dict:
    arms = fork_arms(macro_score, frozen_threshold)
    released = release_arms(arms)
    out = {"definition": "blue_takes_first_dragon_by_14", "mutually_exclusive": released["mutually_exclusive"],
           "status": "released" if released["released"] else "local_only", "arms": {}}
    for name, entry in released["arms"].items():
        out["arms"][name] = {"floor": entry["floor"], **({"n_band": entry["n_band"], "rate_band": entry["rate_band"]}
                                                         if released["released"] else {})}
    if released["released"]:
        a, b = arms["blue_tempo_edge"], arms["red_tempo_edge"]
        ci = cluster_bootstrap_rate_difference(np.array([u.series for u in a]), np.array([u.outcome for u in a]),
                                               np.array([u.series for u in b]), np.array([u.outcome for u in b]))
        low, high = round_outwards(ci["ci95_low"], ci["ci95_high"])
        out["gap_ci95_pp_band"] = f"{low}-{high}" if low >= 0 else None
        out["gap_ci_excludes_zero"] = bool(ci["ci95_low"] > 0 or ci["ci95_high"] < 0)
    return out


def policy_block(score, label: str) -> dict:
    m = series_accuracy(score.steps, score.model_hits)
    a = series_accuracy(score.steps, score.a_hits)
    b = series_accuracy(score.steps, score.b_hits)
    acc = {"model": equal_series(m), "league_patch": equal_series(a), "opponent_patch": equal_series(b)}
    better = "league_patch" if acc["league_patch"] >= acc["opponent_patch"] else "opponent_patch"
    best = a if better == "league_patch" else b
    series = sorted(m)
    delta = np.array([m[s] - best[s] for s in series])
    boot = paired_series_bootstrap(np.array(series), delta) if series else None
    return {"slice": label, "pick_steps": len(score.steps), "series": len(series),
            "top5_accuracy": {k: round(v, 4) for k, v in acc.items()}, "better_baseline": better,
            "lift": round(acc["model"] - acc[better], 4),
            "bootstrap": None if boot is None else {k: (round(v, 5) if isinstance(v, float) else v) for k, v in boot.items()}}


def macro_block(score, label: str) -> dict:
    if not len(score.games):
        return {"slice": label, "games": 0}
    base = multiclass_brier(score.base_p, score.y)
    model = multiclass_brier(score.model_p, score.y)
    boot = paired_series_bootstrap(np.array([g.series_id for g in score.games]), base - model)
    return {"slice": label, "games": len(score.games), "series": len({g.series_id for g in score.games}),
            "brier_baseline": round(float(base.mean()), 5), "brier_model": round(float(model.mean()), 5),
            "brier_delta": round(float((base - model).mean()), 5),
            "class_share": {c: round(float(np.mean(score.y == i)), 3) for i, c in enumerate(CLASSES)},
            "bootstrap": {k: (round(v, 5) if isinstance(v, float) else v) for k, v in boot.items()}}


@dataclass
class Analysis:
    index: object
    feeds: dict
    asm: object
    splits: Counter
    canonical: int
    labelled: int
    pre_train: list
    pre_dev: list
    holdout: list
    scored_holdout: list
    promotion: list
    lcs_series: set
    universe: list
    modeled: bool
    policy: object
    macro: object
    freeze_hash: str
    depth: dict
    deep_series: list
    policy_score: object = None
    macro_score: object = None
    promo_policy: object = None
    promo_macro: object = None

    @property
    def games(self) -> list:
        return self.asm.games


def analyse(pack: Path) -> Analysis:
    index = load_index(pack)
    feeds = parse_all(pack, index.series)
    asm = assemble(index, feeds)
    games = asm.games
    splits = Counter(e.split for e in index.series)

    canonical = sum(1 for g in games if g.draft is not None)
    labelled = sum(1 for g in games if g.label is not None)
    pre_train = [g for g in games if g.split == "train" and g.scored]
    pre_dev = [g for g in games if g.split == "dev" and g.scored]
    holdout = [g for g in games if g.split == "holdout"]
    scored_holdout = [g for g in holdout if g.scored]
    promotion = [g for g in games if g.split == "promotion" and g.scored]
    lcs_series = {g.series_id for g in scored_holdout if g.entry.league == index.protocol.focus_league}

    universe = universe_of(pre_train + pre_dev, index.names_by_id)
    modeled = len(pre_train) >= MIN_FIT["train"] and len(pre_dev) >= MIN_FIT["dev"]
    policy = fit_policy(pre_train, pre_dev, universe) if modeled else None
    macro = fit_macro(pre_train, pre_dev) if modeled else None
    freeze_hash = hashlib.sha256(json.dumps({
        "selection": index.selection_hash, "cutoff": index.protocol.cutoff, "universe": len(universe),
        "policy": policy.fingerprint() if policy else None, "macro": macro.fingerprint() if macro else None,
        "formats": sorted(asm.format_by_event.items())}, sort_keys=True).encode()).hexdigest()[:16]

    depth, deep_series = bo5_depth(holdout)
    result = Analysis(index, feeds, asm, splits, canonical, labelled, pre_train, pre_dev, holdout, scored_holdout,
                      promotion, lcs_series, universe, modeled, policy, macro, freeze_hash, depth, deep_series)
    if modeled:
        result.policy_score = score_policy(policy, pre_train + pre_dev, scored_holdout, universe)
        result.macro_score = score_macro(macro, scored_holdout)
        result.promo_policy = score_policy(policy, pre_train + pre_dev, promotion, universe)
        result.promo_macro = score_macro(macro, promotion)
    return result


def run(pack: Path, out: Path, mode: str) -> dict:
    started = time.monotonic()
    out.mkdir(parents=True, exist_ok=True)
    before = dir_bytes(out)
    a = analyse(pack)
    index, feeds, asm, games, splits = a.index, a.feeds, a.asm, a.games, a.splits
    protocol = index.protocol
    canonical, labelled, scored_holdout, lcs_series = a.canonical, a.labelled, a.scored_holdout, a.lcs_series
    universe, modeled, policy, macro, freeze_hash = a.universe, a.modeled, a.policy, a.macro, a.freeze_hash
    depth, deep_series, holdout = a.depth, a.deep_series, a.holdout
    fit_counts = {"train_games": len(a.pre_train), "dev_games": len(a.pre_dev), "min_train_games": MIN_FIT["train"],
                  "min_dev_games": MIN_FIT["dev"]}
    if modeled:
        policy_score, macro_score, promo_policy, promo_macro = a.policy_score, a.macro_score, a.promo_policy, a.promo_macro
        pol = policy_block(policy_score, "holdout")
        mac = macro_block(macro_score, "holdout")
        examples = late_examples(deep_series, holdout, policy_score, macro_score)
        fork = fork_release(macro_score, macro.fork_threshold)
        generated_illegal = policy_score.illegal_generated + promo_policy.illegal_generated
        policy_extra = {"frozen": {"k_league_patch": policy.params.k_lp, "k_team": policy.params.k_team,
                                   "k_team_patch": policy.params.k_team_patch, "l2": policy.l2,
                                   "universe_size": len(universe), "top_k": TOP_K},
                        "promotion": policy_block(promo_policy, "promotion") if promo_policy.steps else {"slice": "promotion", "pick_steps": 0}}
        macro_extra = {"frozen_l2": list(macro.l2), "promotion": macro_block(promo_macro, "promotion")}
    else:
        pol = {"slice": "holdout", "status": "not_fitted", "lift": None, "bootstrap": None}
        mac = {"slice": "holdout", "status": "not_fitted", "brier_delta": None, "bootstrap": None}
        examples, fork, generated_illegal = [], {"status": "not_fitted"}, 0
        policy_extra, macro_extra = {}, {}
    local = out / "local"
    local.mkdir(exist_ok=True)
    (local / "evidence.json").write_text(json.dumps({"late_series_examples": examples}, indent=1) + "\n")

    eligible_gold = [g for g in scored_holdout]
    fresh_gold = [g for g in eligible_gold if g.gold is not None and g.gold_semantics]
    gold_rate = rate(len(fresh_gold), len(eligible_gold))
    gold_fields = Counter(f for f in (feeds[s].games[k].gold_field for s in feeds for k in feeds[s].games) if f)

    accepted_illegal = independent_legality(games) + generated_illegal
    fixtures = run_fixture_suite()
    wall = (time.monotonic() - started) / 60
    rss = peak_rss_gib()
    disk = (dir_bytes(out) - before) / GIB

    gates = {
        "series_attempted": gate(len(index.series), protocol.expected_series,
                                 len(index.series) == protocol.expected_series and len(feeds) == len(index.series)),
        "canonical_draft_rate": gate(rate(canonical, asm.candidates), BARS["canonical_draft"],
                                     asm.candidates > 0 and canonical / asm.candidates >= BARS["canonical_draft"]),
        "dragon_label_rate": gate(rate(labelled, asm.candidates), BARS["dragon_label"],
                                  asm.candidates > 0 and labelled / asm.candidates >= BARS["dragon_label"]),
        "holdout_scored_games": gate(len(scored_holdout), BARS["holdout_games"], len(scored_holdout) >= BARS["holdout_games"]),
        "holdout_scored_series": gate(len({g.series_id for g in scored_holdout}), BARS["holdout_series"],
                                      len({g.series_id for g in scored_holdout}) >= BARS["holdout_series"]),
        "holdout_lcs_series": gate(len(lcs_series), BARS["holdout_lcs_series"], len(lcs_series) >= BARS["holdout_lcs_series"]),
        "zero_accepted_illegal_drafts": gate(accepted_illegal, 0, accepted_illegal == 0),
        "fixtures_all_pass": gate(fixtures["passed"], fixtures["total"], fixtures["passed"] == fixtures["total"]),
        "models_fitted": gate(modeled, True, modeled),
        "policy_top5_lift": gate(pol["lift"], BARS["top5_lift"], pol["lift"] is not None and pol["bootstrap"] is not None and pol["lift"] >= BARS["top5_lift"]),
        "policy_lift_ci_low_above_zero": gate(pol["bootstrap"]["ci95_low"] if pol["bootstrap"] else None, 0,
                                              pol["bootstrap"] is not None and pol["bootstrap"]["ci95_low"] > 0),
        "macro_brier_delta": gate(mac.get("brier_delta"), BARS["brier_delta"],
                                  mac.get("brier_delta") is not None and mac["brier_delta"] >= BARS["brier_delta"]),
        "macro_delta_ci_low_above_zero": gate(mac["bootstrap"]["ci95_low"] if mac.get("bootstrap") else None, 0,
                                              bool(mac.get("bootstrap")) and mac["bootstrap"]["ci95_low"] > 0),
        "bo5_reach_game_4": gate(depth["game_4"], BARS["bo5_g4_plus"], depth["game_4"] >= BARS["bo5_g4_plus"]),
        "bo5_reach_game_5": gate(depth["game_5"], BARS["bo5_g5"], depth["game_5"] >= BARS["bo5_g5"]),
        "late_series_examples_local": gate(sum(e["fearless_locks_verified"] for e in examples), BARS["late_examples"],
                                           sum(e["fearless_locks_verified"] for e in examples) >= BARS["late_examples"]),
        "disk_gib": gate(round(disk, 4), LIMITS["disk_gib"], disk <= LIMITS["disk_gib"]),
        "peak_rss_gib": gate(round(rss, 3), LIMITS["rss_gib"], rss <= LIMITS["rss_gib"]),
        "wall_minutes": gate(round(wall, 2), LIMITS["wall_minutes"], wall <= LIMITS["wall_minutes"]),
    }
    verdict = "GO" if all(g["pass"] for g in gates.values()) else "NO-GO"
    seasons = defaultdict(Counter)
    for event, fmt in asm.format_by_event.items():
        season = next((e.season for e in index.series if e.event == event), 0)
        seasons[f"season_{season}"][fmt] += 1
    patches = defaultdict(set)
    for g in games:
        patches[g.split].add(g.patch)
    choices = Counter()
    for g in scored_holdout:
        if g.choice:
            choices[f"holder_{g.choice['holder']}"] += 1
            if g.choice.get("order"):
                choices[f"holder_took_{g.choice['order']}_pick_side_{g.choice['side']}"] += 1
    return {
        "tool": "wargraph-day1-diagnostic",
        "mode": mode,
        "verdict": verdict,
        "freeze_hash": freeze_hash,
        "selection_hash": index.selection_hash,
        "split": {"cutoff_utc": protocol.cutoff_day.replace("-", "_"), "series": dict(splits),
                  "holdout_definition": protocol.holdout_definition, "promotion": protocol.promotion_definition},
        "gates": gates,
        "ingest": {"candidate_finished_games": asm.candidates, "canonical_drafts": canonical, "labelled_games": labelled,
                   "draft_rejections": dict(sorted(asm.reasons.items())),
                   "label_resolution": dict(sorted(asm.label_reasons.items())),
                   "roster_verified_drafts": asm.roster_verified, "stream_compared_drafts": asm.stream_compared,
                   "counters": {key_name(k): asm.counters.get(k, 0) for k in REPORTED_COUNTERS}},
        "rules": {"fearless_events_by_season": {k: dict(v) for k, v in seasons.items()},
                  "patches_per_split": {k: len(v) for k, v in patches.items()},
                  "first_pick_rule": {f"season_{season}": "first_selection_side_or_order" if rules_for(era).first_selection
                                      else "blue_first" for season, era in protocol.eras.items()},
                  "first_selection_holdout": dict(sorted(choices.items())),
                  "atakhan_assumed": False},
        "policy": {**pol, **policy_extra},
        "macro": {**mac, **macro_extra},
        "fit": fit_counts,
        "bo5_depth": {"holdout_series_reaching": depth, "late_examples_saved_locally": len(examples)},
        "coach_fork": fork,
        "gold_14m": {"eligible_holdout_games": len(eligible_gold), "fresh_same_clock_rate": gold_rate,
                     "threshold": BARS["gold_fresh"],
                     "field": (gold_fields.most_common(1)[0][0].replace(".", "_").lower() if gold_fields else "none"),
                     "status": "qualifies" if gold_rate is not None and gold_rate >= BARS["gold_fresh"] else "omitted"},
        "fixtures": fixtures,
        "stats": {"bootstrap_draws": BOOTSTRAP_DRAWS, "bootstrap_seed": BOOTSTRAP_SEED,
                  "brier": "multiclass_sum_of_squares_blue_red_neither"},
        "resources": {"workers": WORKERS, "decompressed_files": 0},
    }
