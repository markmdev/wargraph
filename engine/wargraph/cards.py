from __future__ import annotations

import re
from decimal import ROUND_CEILING, ROUND_FLOOR, ROUND_HALF_UP, Decimal

from .guard import LeakError, assert_allowlisted
from .index import STARTER, Protocol, protocol_by_definition
from .release import MAX_SERIES_SHARE, MIN_EACH_OUTCOME, MIN_GAMES, MIN_OPPONENTS, MIN_SERIES, N_BUCKET, RATE_BAND

CARD_IDS = ("coach-fork", "opponent-pick", "first-dragon", "gold-14m", "bo5-depth", "integrity")
PROVENANCE = ("synthetic", "real_pack")
LATE_SERIES_GATES = frozenset({"bo5_reach_game_4", "bo5_reach_game_5", "late_series_examples_local"})
FORK_ARMS = ("blue_tempo_edge", "red_tempo_edge")
ARM_LABEL = {"blue_tempo_edge": "Blue tempo edge", "red_tempo_edge": "Red tempo edge"}
N_BAND = re.compile(r"^(\d{1,4})-(\d{1,4})$")
RATE_BAND_TEXT = re.compile(r"^(\d{1,3})-(\d{1,3})%$")
GATE_LABELS = {
    "series_attempted": "Series attempted",
    "canonical_draft_rate": "Finished games with a reconciled canonical draft",
    "dragon_label_rate": "Finished games with a resolved first-dragon-by-14 label",
    "holdout_scored_games": "Held-out games fully scored",
    "holdout_scored_series": "Held-out series fully scored",
    "holdout_lcs_series": "Held-out {focus} series",
    "zero_accepted_illegal_drafts": "Illegal drafts accepted (recorded and generated)",
    "fixtures_all_pass": "Corruption fixtures passed",
    "models_fitted": "Models fitted on pre-cutoff data",
    "policy_top5_lift": "Opponent Top-5 pick lift over the better baseline",
    "policy_lift_ci_low_above_zero": "Top-5 lift, 95% lower bound",
    "macro_brier_delta": "First Dragon by 14:00 multiclass Brier reduction",
    "macro_delta_ci_low_above_zero": "Brier reduction, 95% lower bound",
    "bo5_reach_game_4": "Held-out Bo5 series reaching Game 4",
    "bo5_reach_game_5": "Held-out Bo5 series reaching Game 5",
    "late_series_examples_local": "Late-series examples verified locally",
    "disk_gib": "Added disk (GiB)",
    "peak_rss_gib": "Peak memory (GiB)",
    "wall_minutes": "Wall time (seconds)",
}
HYPERPARAMETER_KEYS = frozenset({"frozen", "frozen_l2", "k_league_patch", "k_team", "k_team_patch", "l2", "universe_size"})


class CardError(ValueError):
    pass


def _ci(boot: dict) -> list:
    return [boot["ci95_low"], boot["ci95_high"]]


def _policy(block: dict) -> dict:
    return {"pick_steps": block["pick_steps"], "series": block["series"], "top5": dict(block["top5_accuracy"]),
            "better_baseline": block["better_baseline"], "lift": block["lift"], "ci95": _ci(block["bootstrap"]),
            "draws": block["bootstrap"]["draws"], "seed": block["bootstrap"]["seed"]}


def _macro(block: dict) -> dict:
    return {"games": block["games"], "series": block["series"], "brier_baseline": block["brier_baseline"],
            "brier_model": block["brier_model"], "delta": block["brier_delta"], "ci95": _ci(block["bootstrap"]),
            "class_share": dict(block["class_share"])}


def _check_summary(summary: dict, provenance: str) -> dict:
    if provenance not in PROVENANCE:
        raise CardError(f"provenance must be one of {', '.join(PROVENANCE)}")
    try:
        assert_allowlisted(summary)
    except LeakError as error:
        raise CardError(f"gate summary refused: {error}") from error
    if summary.get("mode") not in ("pack", "synthetic"):
        raise CardError("gate summary has no run mode")
    if summary["mode"] == "synthetic" and provenance != "synthetic":
        raise CardError("a synthetic self-test summary can only be labelled synthetic")
    if summary.get("verdict") not in ("GO", "NO-GO"):
        raise CardError("gate summary has no verdict")
    if provenance == "real_pack" and protocol_of(summary) is not STARTER:
        raise CardError("an invented-pack summary can only be labelled synthetic")
    return summary


def protocol_of(summary: dict) -> Protocol:
    try:
        return protocol_by_definition(summary["split"]["holdout_definition"])
    except StopIteration as error:
        raise CardError("gate summary has an unknown holdout definition") from error


def _fresh_games(gold: dict) -> int:
    return round((gold["fresh_same_clock_rate"] or 0.0) * gold["eligible_holdout_games"])


def scorecard(summary: dict, provenance: str) -> dict:
    s = _check_summary(summary, provenance)
    gates = s["gates"]
    ingest = s["ingest"]
    depth = s["bo5_depth"]["holdout_series_reaching"]
    fork = s["coach_fork"]
    protocol = protocol_of(s)
    return {
        "provenance": provenance,
        "verdict": s["verdict"],
        "failed_gates": [k for k, g in gates.items() if not g["pass"]],
        "freeze_hash": s["freeze_hash"],
        "selection_hash": s["selection_hash"],
        "split": {"cutoff": s["split"]["cutoff_utc"].replace("_", "-"), "train_season": protocol.train_season,
                  "series": dict(s["split"]["series"]), "holdout": protocol.holdout_text,
                  "promotion": f"{protocol.promotion_name}, scored separately and never gated",
                  "promotion_name": protocol.promotion_name},
        "ingest": {
            "series_attempted": gates["series_attempted"]["value"],
            "candidate_finished_games": ingest["candidate_finished_games"],
            "canonical_drafts": ingest["canonical_drafts"],
            "canonical_draft_rate": gates["canonical_draft_rate"]["value"],
            "dragon_label_rate": gates["dragon_label_rate"]["value"],
            "draft_rejections": dict(ingest["draft_rejections"]),
            "label_resolution": dict(ingest["label_resolution"]),
            "roster_verified_drafts": ingest["roster_verified_drafts"],
            "accepted_illegal": gates["zero_accepted_illegal_drafts"]["value"],
            "wall_seconds": round(gates["wall_minutes"]["value"] * 60),
            "peak_rss_gib": gates["peak_rss_gib"]["value"],
            "disk_gib": gates["disk_gib"]["value"],
            "workers": s["resources"]["workers"],
        },
        "gates": [{"id": k, "label": GATE_LABELS[k].format(focus=protocol.focus_name), "value": g["value"],
                   "threshold": g["threshold"], "pass": g["pass"]}
                  for k, g in gates.items() if k in GATE_LABELS],
        "first_selection_unknown": s["rules"]["first_selection_holdout"]["holder_unknown"],
        "policy": {"holdout": _policy(s["policy"]), "promotion": _policy(s["policy"]["promotion"])},
        "macro": {"holdout": _macro(s["macro"]), "promotion": _macro(s["macro"]["promotion"])},
        "gold_14m": {"eligible": s["gold_14m"]["eligible_holdout_games"], "fresh": _fresh_games(s["gold_14m"]),
                     "fresh_same_clock_rate": s["gold_14m"]["fresh_same_clock_rate"],
                     "threshold": s["gold_14m"]["threshold"], "field": s["gold_14m"]["field"],
                     "status": s["gold_14m"]["status"]},
        "bo5_depth": {"reaching": [depth[f"game_{k}"] for k in range(1, 6)],
                      "ending": [depth[f"raw_series_ending_at_game_{k}"] for k in range(1, 6)],
                      "bar_g4": gates["bo5_reach_game_4"]["threshold"], "bar_g5": gates["bo5_reach_game_5"]["threshold"]},
        "fixtures": {"total": s["fixtures"]["total"], "passed": s["fixtures"]["passed"],
                     "cases": list(s["fixtures"]["cases"])},
        "release_floor": {"min_games": MIN_GAMES, "min_series": MIN_SERIES, "min_opponents": MIN_OPPONENTS,
                          "max_series_share": MAX_SERIES_SHARE, "min_each_outcome": MIN_EACH_OUTCOME,
                          "n_bucket": N_BUCKET, "rate_band_pp": round(RATE_BAND * 100)},
        "coach_fork": {"status": fork["status"], "mutually_exclusive": fork.get("mutually_exclusive", False),
                       "arms": {name: dict(fork.get("arms", {}).get(name, {}).get("floor", {})) for name in FORK_ARMS}},
    }


def _pp(x: float, sign: bool = True) -> str:
    text = f"{abs(x) * 100:.2f}"
    return (("+" if x >= 0 else "−") if sign else ("" if x >= 0 else "−")) + text + " pp"


def _pct(x: float, places: int = 1) -> str:
    return f"{x * 100:.{places}f}%"


def _num(x: float, places: int = 4, rounding=ROUND_HALF_UP) -> str:
    text = Decimal(repr(x)).quantize(Decimal(1).scaleb(-places), rounding=rounding)
    return ("−" if text < 0 else "") + str(abs(text))


def _interval(low: float, high: float, places: int = 4) -> str:
    return f"{_num(low, places, ROUND_FLOOR)} to {_num(high, places, ROUND_CEILING)}"


def _pp_interval(low: float, high: float) -> str:
    def pp(x: float, rounding) -> str:
        value = Decimal(repr(x * 100)).quantize(Decimal("0.01"), rounding=rounding)
        return ("+" if value >= 0 else "−") + f"{abs(value)} pp"
    return f"{pp(low, ROUND_FLOOR)} to {pp(high, ROUND_CEILING)}"


def _thousands(n: int) -> str:
    return f"{n:,}"


def _band(text: str, pattern: re.Pattern, what: str) -> tuple[int, int]:
    m = pattern.match(text or "")
    if not m:
        raise CardError(f"{what} is not a released band")
    low, high = int(m.group(1)), int(m.group(2))
    return low, high


def _fork_card(fork: dict) -> dict:
    if fork.get("status") != "released" or not fork.get("mutually_exclusive"):
        raise CardError("coach fork was not released; the verified receipt stays local")
    figures = []
    for name in FORK_ARMS:
        arm = fork["arms"][name]
        if not arm["floor"]["pass"]:
            raise CardError("coach fork arm failed the release floor")
        n_low, n_high = _band(arm["n_band"], N_BAND, "game count")
        if n_high - n_low != N_BUCKET - 1 or n_low % N_BUCKET:
            raise CardError("game count band is not 25 wide")
        r_low, r_high = _band(arm["rate_band"], RATE_BAND_TEXT, "rate")
        if r_high - r_low != round(RATE_BAND * 100) or r_low % 5:
            raise CardError("rate band is not 5 points wide")
        figures.append({"label": f"{ARM_LABEL[name]} · blue first dragon by 14:00", "value": f"{r_low}–{r_high}%"})
        figures.append({"label": f"{ARM_LABEL[name]} · games", "value": f"{n_low}–{n_high}"})
    gap = fork.get("gap_ci95_pp_band")
    g_low, g_high = _band(gap, N_BAND, "gap interval")
    excludes = " · excludes 0 before rounding" if fork.get("gap_ci_excludes_zero") is True else ""
    figures.append({"label": "Gap, 95% series-bootstrap interval rounded outwards", "value": f"{g_low}–{g_high} pp{excludes}"})
    blue = fork["arms"]["blue_tempo_edge"]["rate_band"].rstrip("%").split("-")
    red = fork["arms"]["red_tempo_edge"]["rate_band"].rstrip("%").split("-")
    return {
        "id": "coach-fork", "kicker": "Coach fork · First Dragon by 14:00",
        "title": "Blue's first-dragon rate splits by the draft's bot-side tempo edge",
        "headline": {"value": f"{blue[0]}–{blue[1]}% vs {red[0]}–{red[1]}%",
                     "label": "Blue takes first dragon by 14:00 · blue tempo edge vs red tempo edge"},
        "figures": figures + [{"label": "Release floor", "value": "Both arms pass · mutually exclusive"}],
        "limits": [
            "Descriptive split of held-out games by the frozen draft tempo gap, not a causal effect of any single pick.",
            "Counts are 25-wide bands and rates 5-point bands; exact counts stay on the local workstation.",
            "Each arm cleared 50+ games, 12+ series, 4+ opponents, no series above 10%, 5+ games on each outcome.",
            "Atakhan is never assumed; the label is the first unreversed dragon at game clock 14:00 or earlier.",
        ],
    }


def _pick_card(policy: dict, protocol: Protocol) -> dict:
    boot = policy["bootstrap"]
    top5 = policy["top5_accuracy"]
    better = policy["better_baseline"]
    promo = policy["promotion"]
    better_label = "opponent/patch" if better == "opponent_patch" else "league/patch"
    return {
        "id": "opponent-pick", "kicker": "Opponent response · held-out Top-5",
        "title": f"The offline policy model has the opponent's next pick in its Top 5 {top5['model'] / top5[better]:.1f}× as often as the best baseline",
        "headline": {"value": _pp(policy["lift"]), "label": f"Top-5 lift over the better baseline ({better_label})"},
        "figures": [
            {"label": "95% paired series-bootstrap interval, rounded outwards", "value": _pp_interval(boot["ci95_low"], boot["ci95_high"])},
            {"label": "Model Top-5 accuracy", "value": _pct(top5["model"])},
            {"label": f"Better baseline ({better_label})", "value": _pct(top5[better])},
            {"label": "Held-out pick steps · series", "value": f"{_thousands(policy['pick_steps'])} · {policy['series']}"},
            {"label": "Bootstrap", "value": f"{_thousands(boot['draws'])} draws · seed {boot['seed']}"},
        ],
        "limits": [
            f"{protocol.promotion_name} is out of distribution: {_pp(promo['lift'])} on {promo['series']} series, reported, not gated.",
            "Every series gets equal weight; only champions legal at that pick are ranked, for model and baselines alike.",
        ],
    }


def _dragon_card(macro: dict, protocol: Protocol) -> dict:
    boot = macro["bootstrap"]
    promo = macro["promotion"]
    neither = macro["class_share"]["neither"]
    limits = [
        f"{protocol.promotion_name} missed: Brier change {_num(promo['brier_delta'])} on {promo['series']} series. Reported, not gated.",
        "Descriptive forecast from the completed draft at the 14:00 cut, not a causal effect of a pick.",
    ]
    if neither == 0:
        limits.append("No held-out game reached 14:00 without a dragon, so the neither class is untested here.")
    return {
        "id": "first-dragon", "kicker": "Draft-linked macro · First Dragon by 14:00",
        "title": "The completed draft sharpens the first-dragon forecast beyond league, side and team strength",
        "headline": {"value": _num(macro["brier_delta"]), "label": "Multiclass Brier reduction (blue / red / neither)"},
        "figures": [
            {"label": "Brier · baseline → model", "value": f"{_num(macro['brier_baseline'])} → {_num(macro['brier_model'])}"},
            {"label": "95% paired series-bootstrap interval, rounded outwards", "value": _interval(boot["ci95_low"], boot["ci95_high"])},
            {"label": "Held-out games · series", "value": f"{macro['games']} · {macro['series']}"},
        ],
        "limits": limits,
    }


def _gold_card(gold: dict) -> dict:
    eligible = gold["eligible_holdout_games"]
    rate = gold["fresh_same_clock_rate"] or 0.0
    covered = _fresh_games(gold)
    where = "every held-out game" if covered == eligible else f"{covered} of {eligible} held-out games"
    return {
        "id": "gold-14m", "kicker": "14-minute earned gold · coverage",
        "title": f"Both teams' cumulative earned gold is observed fresh at the same clock in {where}",
        "headline": {"value": _pct(rate, 0), "label": f"Fresh same-clock coverage · {covered}/{eligible} held-out games"},
        "figures": [
            {"label": "Field", "value": gold["field"]},
            {"label": "Bar to show the curve", "value": _pct(gold["threshold"], 0)},
            {"label": "Status", "value": "Qualifies" if gold["status"] == "qualifies" else "Omitted"},
        ],
        "limits": [
            "Coverage only: this run computed no gold values, so no gold differential is claimed from real data.",
            "Earned gold is cumulative; wallet money and item purchases are never used.",
        ],
    }


def _depth_card(depth: dict, gates: dict) -> dict:
    reach = [depth[f"game_{k}"] for k in range(1, 6)]
    bar4 = gates["bo5_reach_game_4"]["threshold"]
    missed = [k for k, g in gates.items() if not g["pass"]]
    limits = [f"{reach[3]} held-out contiguous scored series reached Game 4 (bar: {bar4})."]
    if "bo5_reach_game_4" in missed:
        which = "the one gate this run missed" if len(missed) == 1 else f"one of {len(missed)} missed gates"
        scope = " for late-series validation" if set(missed) <= LATE_SERIES_GATES else ""
        limits.append(f"Game 4 sample floor missed, {which}. Pre-registered verdict: NO-GO{scope}.")
    limits.append("Support is shown by actual game number, never by simulated series.")
    return {
        "id": "bo5-depth", "kicker": "Bo5 depth · held-out series by game reached",
        "title": "How many held-out series actually reached each game",
        "headline": {"value": f"{reach[3]} · {reach[4]}", "label": "Series reaching Game 4 · Game 5"},
        "figures": [{"label": f"Game {k}", "value": str(v)} for k, v in enumerate(reach, start=1)],
        "limits": limits,
    }


def _integrity_card(s: dict) -> dict:
    g = s["gates"]
    return {
        "id": "integrity", "kicker": "Integrity · ingest, legality and corruption",
        "title": "Every draft is replayed through a Fearless referee before anything is scored",
        "headline": {"value": f"{s['fixtures']['passed']}/{s['fixtures']['total']}", "label": "Corruption fixtures passed"},
        "figures": [
            {"label": "Illegal drafts accepted", "value": str(g["zero_accepted_illegal_drafts"]["value"])},
            {"label": "Canonical drafts", "value": f"{g['canonical_draft_rate']['value'] * 100:.2f}%"},
            {"label": "First-dragon labels", "value": _pct(g["dragon_label_rate"]["value"], 0)},
            {"label": "Series attempted", "value": str(g["series_attempted"]["value"])},
            {"label": "Wall time (seconds)", "value": f"{round(g['wall_minutes']['value'] * 60)} s"},
        ],
        "limits": ["Fixtures are planted corruptions in synthetic feeds; they prove the checks refuse bad input, not that every real anomaly is known."],
    }


def _cohort(s: dict, provenance: str) -> str:
    source = "LoL starter pack" if provenance == "real_pack" else "invented synthetic pack"
    return f"{s['gates']['series_attempted']['value']}-series {source} · holdout {protocol_of(s).holdout_text}"


def verified_payload(summary: dict, provenance: str) -> dict:
    s = _check_summary(summary, provenance)
    card = scorecard(s, provenance)
    protocol = protocol_of(s)
    cards = [_fork_card(s["coach_fork"]), _pick_card(s["policy"], protocol), _dragon_card(s["macro"], protocol),
             _gold_card(s["gold_14m"]),
             _depth_card(s["bo5_depth"]["holdout_series_reaching"], s["gates"]), _integrity_card(s)]
    return {"schema": 2, "provenance": provenance, "cohort": _cohort(s, provenance), "freeze_hash": s["freeze_hash"],
            "scorecard": card, "cards": cards}


def find_keys(obj, keys: frozenset) -> list[str]:
    found = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k in keys:
                found.append(k)
            found += find_keys(v, keys)
    elif isinstance(obj, list):
        for v in obj:
            found += find_keys(v, keys)
    return found
