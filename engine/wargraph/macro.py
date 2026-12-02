from __future__ import annotations

import hashlib
import math
from collections import defaultdict
from dataclasses import dataclass

import numpy as np

from .games import GameData
from .stats import Multinomial, multiclass_brier, select_multinomial

FOLDS = 5
K_TEAM = 10.0
K_CHAMP = 20.0
K_PRIOR = 30.0
ELO_K = 24.0
BASELINE_FEATURES = ("prior_blue", "prior_red", "prior_neither", "elo_diff", "blue_team_take", "red_team_take",
                     "blue_team_neither", "red_team_neither")
DRAFT_FEATURES = ("blue_draft_take", "red_draft_take", "draft_neither")


def logit(p: float) -> float:
    p = min(max(p, 1e-4), 1 - 1e-4)
    return math.log(p / (1 - p))


def fold_of(series_id: str) -> int:
    return int(hashlib.sha256(series_id.encode()).hexdigest()[:8], 16) % FOLDS


class MacroTables:
    def __init__(self, games: list[GameData]):
        self.n = len(games)
        self.class_counts = np.zeros(3)
        self.league = defaultdict(lambda: np.zeros(3))
        self.lp = defaultdict(lambda: np.zeros(3))
        self.team = defaultdict(lambda: np.zeros(3))
        self.champ = defaultdict(lambda: np.zeros(3))
        for g in games:
            y = g.label
            self.class_counts[y] += 1
            self.league[g.region][y] += 1
            self.lp[(g.region, g.patch)][y] += 1
            for team, own in ((g.draft.blue, 0), (g.draft.red, 1)):
                took = 0 if y == own else (2 if y == 2 else 1)
                self.team[team][took] += 1
                for c in g.draft.picks(team):
                    self.champ[c][took] += 1
        total = max(1.0, self.class_counts.sum())
        self.base = (self.class_counts + 1) / (total + 3)
        side_total = max(1.0, sum(v.sum() for v in self.team.values()))
        team_sum = sum(self.team.values(), np.zeros(3))
        self.take_base = (team_sum[0] + 1) / (side_total + 2)
        self.neither_base = (team_sum[2] + 1) / (side_total + 2)

    def prior(self, region: str, patch: str) -> np.ndarray:
        league = self.league.get(region)
        league_p = self.base if league is None else (league + K_PRIOR * self.base) / (league.sum() + K_PRIOR)
        lp = self.lp.get((region, patch))
        return league_p if lp is None else (lp + K_PRIOR * league_p) / (lp.sum() + K_PRIOR)

    def rate(self, counts, idx: int, base: float, k: float) -> float:
        if counts is None:
            return base
        return (counts[idx] + k * base) / (counts.sum() + k)

    def team_features(self, team: str) -> tuple[float, float]:
        counts = self.team.get(team)
        return (logit(self.rate(counts, 0, self.take_base, K_TEAM)),
                logit(self.rate(counts, 2, self.neither_base, K_TEAM)))

    def champ_effect(self, champ: str) -> tuple[float, float]:
        counts = self.champ.get(champ)
        take = logit(self.rate(counts, 0, self.take_base, K_CHAMP)) - logit(self.take_base)
        neither = logit(self.rate(counts, 2, self.neither_base, K_CHAMP)) - logit(self.neither_base)
        return take, neither

    def digest(self) -> str:
        items = sorted((k, tuple(np.round(v, 3))) for k, v in self.champ.items())
        return hashlib.sha256(repr((tuple(self.class_counts), items)).encode()).hexdigest()[:16]


def elo_history(games: list[GameData]) -> tuple[dict, dict]:
    rating: dict = defaultdict(lambda: 1500.0)
    pregame = {}
    for g in sorted(games, key=lambda g: g.order):
        b, r = g.draft.blue, g.draft.red
        pregame[g.game_id] = rating[b] - rating[r]
        if g.winner not in (b, r):
            continue
        expected = 1 / (1 + 10 ** ((rating[r] - rating[b]) / 400))
        score = 1.0 if g.winner == b else 0.0
        rating[b] += ELO_K * (score - expected)
        rating[r] -= ELO_K * (score - expected)
    return pregame, dict(rating)


def draft_features(tables: MacroTables, region: str, patch: str, blue: str, red: str, blue_picks: list,
                   red_picks: list, elo_diff: float) -> tuple[list, list]:
    prior = tables.prior(region, patch)
    bt, bn = tables.team_features(blue)
    rt, rn = tables.team_features(red)
    base = [math.log(prior[0]), math.log(prior[1]), math.log(prior[2]), elo_diff / 400, bt, rt, bn, rn]
    blue_fx = [tables.champ_effect(c) for c in blue_picks]
    red_fx = [tables.champ_effect(c) for c in red_picks]
    draft = [sum(t for t, _ in blue_fx), sum(t for t, _ in red_fx), sum(n for _, n in blue_fx + red_fx)]
    return base, draft


def features(g: GameData, tables: MacroTables, elo_diff: float) -> tuple[list, list]:
    d = g.draft
    return draft_features(tables, g.region, g.patch, d.blue, d.red, d.picks(d.blue), d.picks(d.red), elo_diff)


def matrix(rows: list[GameData], table_for, elo: dict):
    base, full = [], []
    for g in rows:
        b, d = features(g, table_for(g), elo.get(g.game_id, 0.0))
        base.append(b)
        full.append(b + d)
    y = np.array([g.label for g in rows], dtype=int)
    return np.array(base), np.array(full), y


@dataclass
class FrozenMacro:
    baseline: Multinomial
    model: Multinomial
    l2: tuple
    tables: MacroTables
    final_elo: dict
    fork_threshold: float
    digest: str

    def elo_diff(self, blue: str, red: str) -> float:
        return self.final_elo.get(blue, 1500.0) - self.final_elo.get(red, 1500.0)

    def predict(self, region: str, patch: str, blue: str, red: str, blue_picks: list,
                red_picks: list) -> tuple[np.ndarray, np.ndarray]:
        base, draft = draft_features(self.tables, region, patch, blue, red, blue_picks, red_picks,
                                     self.elo_diff(blue, red))
        return self.baseline.predict(np.array([base]))[0], self.model.predict(np.array([base + draft]))[0]

    def fingerprint(self) -> list:
        return [list(self.l2), round(self.fork_threshold, 6), self.digest,
                [round(float(w), 6) for w in self.baseline.weights.ravel()],
                [round(float(w), 6) for w in self.model.weights.ravel()]]


def fit_macro(train: list[GameData], dev: list[GameData]) -> FrozenMacro:
    pre = train + dev
    fold_tables = {f: MacroTables([g for g in pre if fold_of(g.series_id) != f]) for f in range(FOLDS)}
    oof = lambda g: fold_tables[fold_of(g.series_id)]
    pregame, final_elo = elo_history(pre)
    tb, tm, ty = matrix(train, oof, pregame)
    db, dm, dy = matrix(dev, oof, pregame)
    fb, fm, fy = matrix(pre, oof, pregame)
    baseline, l2_b, _ = select_multinomial(tb, ty, db, dy, fb, fy)
    model, l2_m, _ = select_multinomial(tm, ty, dm, dy, fm, fy)
    gaps = dm[:, len(BASELINE_FEATURES)] - dm[:, len(BASELINE_FEATURES) + 1]
    threshold = float(np.median(gaps)) if len(gaps) else 0.0
    tables = MacroTables(pre)
    return FrozenMacro(baseline, model, (l2_b, l2_m), tables, final_elo, threshold, tables.digest())


@dataclass
class MacroScore:
    games: list
    base_p: np.ndarray
    model_p: np.ndarray
    y: np.ndarray
    gaps: np.ndarray

    @property
    def delta(self) -> np.ndarray:
        return multiclass_brier(self.base_p, self.y) - multiclass_brier(self.model_p, self.y)


def score_macro(frozen: FrozenMacro, games: list[GameData]) -> MacroScore:
    elo = {g.game_id: frozen.elo_diff(g.draft.blue, g.draft.red) for g in games}
    xb, xm, y = matrix(games, lambda g: frozen.tables, elo)
    if not len(games):
        empty = np.zeros((0, 3))
        return MacroScore(games, empty, empty, y, np.zeros(0))
    gaps = xm[:, len(BASELINE_FEATURES)] - xm[:, len(BASELINE_FEATURES) + 1]
    return MacroScore(games, frozen.baseline.predict(xb), frozen.model.predict(xm), y, gaps)
