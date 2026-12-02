from __future__ import annotations

import math
import re

from .feed import EARNED_FIELDS
from .fixtures import CASES

ENUM_STRINGS = frozenset({
    "GO", "NO-GO", "BLOCKED", "pack", "synthetic", "wargraph-day1-diagnostic", "2026_03_27",
    "lec_spring_2026_and_lcs_split_2_3_2026", "lcs_promotion_2026_reported_separately", "2029_03_24",
    "apex_spring_2029_and_meridian_split_2029", "meridian_promotion_2029_reported_separately", "holdout", "promotion",
    "league_patch", "opponent_patch", "blue_first", "first_selection_side_or_order", "blue_takes_first_dragon_by_14",
    "released", "local_only", "qualifies", "omitted", "none", "multiclass_sum_of_squares_blue_red_neither",
    "fearless", "standard", "not_fitted",
}) | {f"{level}_{name.lower()}" for level in ("team", "player") for name in EARNED_FIELDS} | frozenset(CASES)
PATTERNS = (
    re.compile(r"^-?\d{1,3}-\d{1,3}%?$"),
    re.compile(r"^[0-9a-f]{16}$"),
    re.compile(r"^[A-Z][A-Za-z]{2,40}(Error|Exception|Warning)$"),
)
KEY_PATTERN = re.compile(r"^[a-z][a-z0-9_]{0,59}$")


class LeakError(ValueError):
    pass


def check_value(value, path: str):
    if value is None or isinstance(value, (bool, int)):
        return
    if isinstance(value, float):
        if not math.isfinite(value):
            raise LeakError(f"non-finite number at {path}")
        return
    if isinstance(value, str):
        if value in ENUM_STRINGS or any(p.match(value) for p in PATTERNS):
            return
        raise LeakError(f"string not allowlisted at {path}")
    if isinstance(value, list):
        for i, item in enumerate(value):
            check_value(item, f"{path}[{i}]")
        return
    if isinstance(value, dict):
        for key, item in value.items():
            if not isinstance(key, str) or not KEY_PATTERN.match(key):
                raise LeakError(f"key not allowlisted under {path}")
            check_value(item, f"{path}.{key}")
        return
    raise LeakError(f"type not allowlisted at {path}")


def assert_allowlisted(summary: dict) -> dict:
    check_value(summary, "summary")
    return summary
