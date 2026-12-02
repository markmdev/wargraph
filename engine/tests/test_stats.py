import numpy as np

from wargraph.policy import equal_series, series_accuracy
from wargraph.stats import BOOTSTRAP_DRAWS, BOOTSTRAP_SEED, multiclass_brier, paired_series_bootstrap


def test_bootstrap_is_deterministic_with_locked_seed():
    groups = np.repeat(np.arange(30).astype(str), 4)
    delta = np.random.default_rng(1).normal(0.02, 0.05, len(groups))
    a, b = paired_series_bootstrap(groups, delta), paired_series_bootstrap(groups, delta)
    assert a == b
    assert a["draws"] == BOOTSTRAP_DRAWS == 2000 and a["seed"] == BOOTSTRAP_SEED == 20261202 and a["clusters"] == 30


def test_multiclass_brier_is_sum_of_squares_over_three_classes():
    p = np.array([[0.5, 0.3, 0.2], [1.0, 0.0, 0.0]])
    y = np.array([2, 0])
    assert np.allclose(multiclass_brier(p, y), [0.25 + 0.09 + 0.64, 0.0])


def test_series_weighting_is_equal_after_averaging_steps():
    class S:
        def __init__(self, sid):
            self.series_id = sid
    steps = [S("long")] * 10 + [S("short")]
    hits = np.array([1.0] * 10 + [0.0])
    assert equal_series(series_accuracy(steps, hits)) == 0.5
