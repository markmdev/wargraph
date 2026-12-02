from __future__ import annotations

from dataclasses import dataclass

import numpy as np

BOOTSTRAP_DRAWS = 2_000
BOOTSTRAP_SEED = 20261202
LAMBDA_GRID = (0.03, 0.3, 3.0, 30.0)


def softmax_rows(z: np.ndarray) -> np.ndarray:
    z = z - z.max(axis=1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(axis=1, keepdims=True)


@dataclass(frozen=True)
class Standardizer:
    mean: np.ndarray
    scale: np.ndarray

    @classmethod
    def fit(cls, x: np.ndarray) -> "Standardizer":
        scale = x.std(axis=0)
        return cls(x.mean(axis=0), np.where(scale > 1e-9, scale, 1.0))

    def apply(self, x: np.ndarray) -> np.ndarray:
        return (x - self.mean) / self.scale


@dataclass(frozen=True)
class Multinomial:
    standardizer: Standardizer
    weights: np.ndarray
    l2: float

    def predict(self, x: np.ndarray) -> np.ndarray:
        z = np.hstack([self.standardizer.apply(x), np.ones((len(x), 1))])
        return softmax_rows(z @ self.weights)


def fit_multinomial(x: np.ndarray, y: np.ndarray, l2: float, classes: int = 3, iterations: int = 60) -> Multinomial:
    standardizer = Standardizer.fit(x)
    design = np.hstack([standardizer.apply(x), np.ones((len(x), 1))])
    n, d = design.shape
    onehot = np.eye(classes)[y]
    beta = np.zeros((d, classes))
    penalty = np.full(d, l2)
    penalty[-1] = 1e-6
    for _ in range(iterations):
        p = softmax_rows(design @ beta)
        grad = design.T @ (p - onehot) + penalty[:, None] * beta
        hessian = np.zeros((d * classes, d * classes))
        for a in range(classes):
            for b in range(classes):
                w = p[:, a] * ((a == b) - p[:, b])
                hessian[a * d:(a + 1) * d, b * d:(b + 1) * d] = (design * w[:, None]).T @ design
        hessian += np.diag(np.tile(penalty, classes) + 1e-6)
        step = np.linalg.solve(hessian, grad.T.reshape(-1)).reshape(classes, d).T
        beta -= step
        if float(np.max(np.abs(step))) < 1e-8:
            break
    return Multinomial(standardizer, beta, l2)


def multiclass_brier(p: np.ndarray, y: np.ndarray) -> np.ndarray:
    onehot = np.eye(p.shape[1])[y]
    return ((p - onehot) ** 2).sum(axis=1)


def select_multinomial(train_x, train_y, dev_x, dev_y, full_x, full_y) -> tuple[Multinomial, float, float]:
    best = None
    for l2 in LAMBDA_GRID:
        model = fit_multinomial(train_x, train_y, l2)
        score = float(multiclass_brier(model.predict(dev_x), dev_y).mean())
        if best is None or score < best[0] - 1e-12:
            best = (score, l2)
    return fit_multinomial(full_x, full_y, best[1]), best[1], best[0]


@dataclass(frozen=True)
class ConditionalLogit:
    mean: np.ndarray
    scale: np.ndarray
    weights: np.ndarray
    l2: float

    def scores(self, x: np.ndarray) -> np.ndarray:
        return ((x - self.mean) / self.scale) @ self.weights


def fit_conditional_logit(x: np.ndarray, legal: np.ndarray, chosen: np.ndarray, l2: float,
                          iterations: int = 50) -> ConditionalLogit:
    flat = x[legal]
    mean = flat.mean(axis=0)
    scale = flat.std(axis=0)
    scale = np.where(scale > 1e-9, scale, 1.0)
    z = (x - mean) / scale
    rows = np.arange(len(chosen))
    w = np.zeros(x.shape[2])
    for _ in range(iterations):
        s = np.where(legal, z @ w, -np.inf)
        s = s - s.max(axis=1, keepdims=True)
        p = np.exp(s)
        p /= p.sum(axis=1, keepdims=True)
        mean_x = np.einsum("nu,nuf->nf", p, z)
        grad = (z[rows, chosen] - mean_x).sum(axis=0) - l2 * w
        second = np.einsum("nu,nuf,nug->fg", p, z, z) - np.einsum("nf,ng->fg", mean_x, mean_x)
        hessian = second + l2 * np.eye(len(w)) + 1e-9 * np.eye(len(w))
        step = np.linalg.solve(hessian, grad)
        w += step
        if float(np.max(np.abs(step))) < 1e-8:
            break
    return ConditionalLogit(mean, scale, w, l2)


def conditional_loglik(model: ConditionalLogit, x: np.ndarray, legal: np.ndarray, chosen: np.ndarray) -> float:
    s = np.where(legal, model.scores(x), -np.inf)
    s = s - s.max(axis=1, keepdims=True)
    log_p = s - np.log(np.exp(s).sum(axis=1, keepdims=True))
    return float(log_p[np.arange(len(chosen)), chosen].mean())


def paired_series_bootstrap(groups: np.ndarray, delta_per_row: np.ndarray,
                            draws: int = BOOTSTRAP_DRAWS, seed: int = BOOTSTRAP_SEED) -> dict:
    unique, inverse = np.unique(groups, return_inverse=True)
    sums = np.bincount(inverse, weights=delta_per_row, minlength=len(unique))
    counts = np.bincount(inverse, minlength=len(unique)).astype(float)
    rng = np.random.default_rng(seed)
    picks = rng.integers(0, len(unique), size=(draws, len(unique)))
    stats = sums[picks].sum(axis=1) / counts[picks].sum(axis=1)
    return {"point": float(sums.sum() / counts.sum()), "ci95_low": float(np.quantile(stats, 0.025)),
            "ci95_high": float(np.quantile(stats, 0.975)), "draws": draws, "seed": seed, "clusters": int(len(unique))}


def cluster_bootstrap_rate_difference(groups_a, y_a, groups_b, y_b,
                                      draws: int = BOOTSTRAP_DRAWS, seed: int = BOOTSTRAP_SEED) -> dict:
    groups = np.concatenate([groups_a, groups_b])
    unique, inverse = np.unique(groups, return_inverse=True)
    arm = np.concatenate([np.zeros(len(y_a)), np.ones(len(y_b))])
    y = np.concatenate([y_a, y_b]).astype(float)
    k = len(unique)
    sum_a = np.bincount(inverse, weights=y * (arm == 0), minlength=k)
    n_a = np.bincount(inverse, weights=(arm == 0).astype(float), minlength=k)
    sum_b = np.bincount(inverse, weights=y * (arm == 1), minlength=k)
    n_b = np.bincount(inverse, weights=(arm == 1).astype(float), minlength=k)
    rng = np.random.default_rng(seed)
    picks = rng.integers(0, k, size=(draws, k))
    na, nb = n_a[picks].sum(axis=1), n_b[picks].sum(axis=1)
    valid = (na > 0) & (nb > 0)
    diff = sum_a[picks].sum(axis=1)[valid] / na[valid] - sum_b[picks].sum(axis=1)[valid] / nb[valid]
    return {"point": float(np.mean(y_a) - np.mean(y_b)), "ci95_low": float(np.quantile(diff, 0.025)),
            "ci95_high": float(np.quantile(diff, 0.975)), "draws": draws, "valid_draws": int(valid.sum()), "seed": seed}
