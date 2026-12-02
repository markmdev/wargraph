import pytest

from wargraph.release import Unit, band_rate, bucket_n, floor_checks, release_arms


def units(n=60, series=15, opponents=5, positives=20, prefix="a"):
    out = []
    for i in range(n):
        out.append(Unit((prefix, i), f"{prefix}s{i % series}", f"o{i % opponents}", i < positives))
    return out


@pytest.mark.parametrize("n,ok", [(49, False), (50, True)])
def test_game_floor(n, ok):
    assert floor_checks(units(n=n, series=12, positives=10))["games"] is ok


@pytest.mark.parametrize("series,ok", [(11, False), (12, True)])
def test_series_floor(series, ok):
    assert floor_checks(units(n=120, series=series, positives=30))["series"] is ok


@pytest.mark.parametrize("opponents,ok", [(3, False), (4, True)])
def test_opponent_floor(opponents, ok):
    assert floor_checks(units(opponents=opponents))["opponents"] is ok


def test_series_share_at_ten_percent_passes_and_above_fails():
    at = [Unit(("a", i), "big" if i < 6 else f"s{i}", f"o{i % 5}", i % 3 == 0) for i in range(60)]
    above = [Unit(("a", i), "big" if i < 7 else f"s{i}", f"o{i % 5}", i % 3 == 0) for i in range(60)]
    assert floor_checks(at)["dominance"] is True
    assert floor_checks(above)["dominance"] is False


@pytest.mark.parametrize("positives,outcome,complement", [(4, False, True), (5, True, True), (55, True, True), (56, True, False)])
def test_minority_floor_on_both_sides(positives, outcome, complement):
    checks = floor_checks(units(n=60, positives=positives))
    assert checks["outcome"] is outcome and checks["complement"] is complement


def test_duplicate_units_fail():
    u = units()
    assert floor_checks(u + [u[0]])["unique_units"] is False


def test_overlapping_arms_release_nothing():
    a = units(prefix="a")
    b = units(prefix="b") + [a[0]]
    result = release_arms({"x": a, "y": b})
    assert result["released"] is False and result["mutually_exclusive"] is False
    assert all("rate_band" not in arm for arm in result["arms"].values())


def test_suppressed_arm_suppresses_partner():
    result = release_arms({"x": units(prefix="a"), "y": units(n=49, series=12, positives=10, prefix="b")})
    assert result["released"] is False
    assert "n_band" not in result["arms"]["x"] and "rate_band" not in result["arms"]["x"]


def test_released_output_is_banded_only():
    result = release_arms({"x": units(prefix="a"), "y": units(n=80, series=16, positives=40, prefix="b")})
    assert result["released"] is True
    assert result["arms"]["x"]["n_band"] == "50-74" and result["arms"]["x"]["rate_band"] == "30-35%"
    assert bucket_n(80) == "75-99" and band_rate(0.5) == "50-55%"
