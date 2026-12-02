from __future__ import annotations

import math
from collections import Counter
from dataclasses import dataclass

MIN_GAMES = 50
MIN_SERIES = 12
MIN_OPPONENTS = 4
MAX_SERIES_SHARE = 0.10
MIN_EACH_OUTCOME = 5
N_BUCKET = 25
RATE_BAND = 0.05


@dataclass(frozen=True)
class Unit:
    key: tuple
    series: str
    opponent: str
    outcome: bool


def floor_checks(units: list[Unit]) -> dict:
    n = len(units)
    series = Counter(u.series for u in units)
    opponents = {u.opponent for u in units}
    positives = sum(1 for u in units if u.outcome)
    share = max(series.values()) / n if n else 1.0
    checks = {
        "games": n >= MIN_GAMES,
        "series": len(series) >= MIN_SERIES,
        "opponents": len(opponents) >= MIN_OPPONENTS,
        "dominance": share <= MAX_SERIES_SHARE,
        "outcome": positives >= MIN_EACH_OUTCOME,
        "complement": n - positives >= MIN_EACH_OUTCOME,
        "unique_units": len({u.key for u in units}) == n,
    }
    checks["pass"] = all(checks.values())
    return checks


def bucket_n(n: int) -> str:
    low = (n // N_BUCKET) * N_BUCKET
    return f"{low}-{low + N_BUCKET - 1}"


def band_rate(rate: float) -> str:
    low = min(math.floor(rate / RATE_BAND + 1e-9) * RATE_BAND, 1.0 - RATE_BAND)
    return f"{round(low * 100)}-{round((low + RATE_BAND) * 100)}%"


def round_outwards(low: float, high: float) -> tuple[int, int]:
    return (math.floor(low / RATE_BAND + 1e-9) * 5, math.ceil(high / RATE_BAND - 1e-9) * 5)


def release_arms(arms: dict[str, list[Unit]]) -> dict:
    keys = [set(u.key for u in units) for units in arms.values()]
    overlap = any(keys[i] & keys[j] for i in range(len(keys)) for j in range(i + 1, len(keys)))
    floors = {name: floor_checks(units) for name, units in arms.items()}
    released = not overlap and all(checks["pass"] for checks in floors.values())
    result = {"mutually_exclusive": not overlap, "arms": {}}
    for name, units in arms.items():
        entry = {"floor": floors[name], "released": released}
        if released:
            entry["n_band"] = bucket_n(len(units))
            entry["rate_band"] = band_rate(sum(u.outcome for u in units) / len(units))
        result["arms"][name] = entry
    result["released"] = released
    return result
