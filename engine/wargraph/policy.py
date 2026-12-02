from __future__ import annotations

import hashlib
from collections import Counter, defaultdict
from dataclasses import dataclass

import numpy as np

from .games import GameData
from .stats import LAMBDA_GRID, ConditionalLogit, conditional_loglik, fit_conditional_logit

TOP_K = 5
K_GLOBAL = 1.0
K_LEAGUE = 50.0
K_PLAYER = 5.0
LP_GRID = (10.0, 40.0, 160.0)
TEAM_GRID = ((5.0, 5.0), (20.0, 5.0), (20.0, 20.0), (80.0, 20.0))
FEATURES = ("log_league_patch", "log_team_patch", "roster_need", "pair_min", "pair_mean", "counter_mean")


@dataclass(frozen=True)
class BaselineParams:
    k_lp: float = 40.0
    k_team: float = 20.0
    k_team_patch: float = 5.0


class PickTables:
    def __init__(self, games: list[GameData], universe: list[str], params: BaselineParams):
        self.universe = universe
        self.ix = {c: i for i, c in enumerate(universe)}
        self.params = params
        u = len(universe)
        self.g = np.zeros(u)
        self.league = defaultdict(lambda: np.zeros(u))
        self.lp = defaultdict(lambda: np.zeros(u))
        self.team = defaultdict(lambda: np.zeros(u))
        self.tp = defaultdict(lambda: np.zeros(u))
        self.player = defaultdict(lambda: np.zeros(u))
        self.pair = np.zeros((u, u))
        self.cross = np.zeros((u, u))
        self.team_games = 0
        for game in games:
            draft = game.draft
            for team in (draft.blue, draft.red):
                other = draft.red if team == draft.blue else draft.blue
                picks = [self.ix[c] for c in draft.picks(team) if c in self.ix]
                opp = [self.ix[c] for c in draft.picks(other) if c in self.ix]
                self.team_games += 1
                for i in picks:
                    self.g[i] += 1
                    self.league[game.region][i] += 1
                    self.lp[(game.region, game.patch)][i] += 1
                    self.team[team][i] += 1
                    self.tp[(team, game.patch)][i] += 1
                    for j in picks:
                        if i != j:
                            self.pair[i, j] += 1
                    for j in opp:
                        self.cross[i, j] += 1
                for pid, champ in zip(game.lineup.get(team, []), game.played.get(team, [])):
                    if champ in self.ix:
                        self.player[pid][self.ix[champ]] += 1
        m = max(1, self.team_games)
        expected = np.outer(self.g, self.g) / m
        self.pmi = np.log((self.pair + 0.5) / (expected + 0.5))
        self.cross_pmi = np.log((self.cross + 0.5) / (expected + 0.5))
        self.p_global = (self.g + K_GLOBAL) / (self.g.sum() + K_GLOBAL * u)
        self.cache: dict = {}

    def digest(self) -> str:
        return hashlib.sha256(np.round(self.pair, 3).tobytes() + np.round(self.g, 3).tobytes()).hexdigest()[:16]

    @staticmethod
    def shrink(counts: np.ndarray | None, prior: np.ndarray, k: float) -> np.ndarray:
        if counts is None:
            return prior
        return (counts + k * prior) / (counts.sum() + k)

    def league_patch(self, region: str, patch: str) -> np.ndarray:
        key = ("lp", region, patch)
        if key not in self.cache:
            league = self.shrink(self.league.get(region), self.p_global, K_LEAGUE)
            self.cache[key] = self.shrink(self.lp.get((region, patch)), league, self.params.k_lp)
        return self.cache[key]

    def team_patch(self, team: str, region: str, patch: str) -> np.ndarray:
        key = ("tp", team, region, patch)
        if key not in self.cache:
            base = self.league_patch(region, patch)
            overall = self.shrink(self.team.get(team), base, self.params.k_team)
            self.cache[key] = self.shrink(self.tp.get((team, patch)), overall, self.params.k_team_patch)
        return self.cache[key]

    def player_pool(self, pid: str, region: str, patch: str) -> np.ndarray:
        return self.shrink(self.player.get(pid), self.league_patch(region, patch), K_PLAYER)


@dataclass
class Step:
    series_id: str
    game_id: str
    number: int
    step: int
    team: str
    legal: np.ndarray
    chosen: int | None
    features: np.ndarray


def legal_mask(tables: PickTables, unavailable) -> np.ndarray:
    legal = np.ones(len(tables.universe), dtype=bool)
    for champ in unavailable:
        if champ in tables.ix:
            legal[tables.ix[champ]] = False
    return legal


def slot_features(tables: PickTables, region: str, patch: str, team: str, lineup: list, mine: list,
                  theirs: list) -> np.ndarray:
    u = len(tables.universe)
    mine = [tables.ix[c] for c in mine if c in tables.ix]
    theirs = [tables.ix[c] for c in theirs if c in tables.ix]
    lp = tables.league_patch(region, patch)
    tp = tables.team_patch(team, region, patch)
    if len(lineup) == 5:
        pools = np.array([tables.player_pool(pid, region, patch) for pid in lineup])
        need = np.ones(5)
        for d in mine:
            share = pools[:, d] / pools[:, d].sum()
            need *= 1.0 - share
        roster = np.log(need @ pools + 1e-9)
    else:
        roster = np.log(tp)
    pair_min = tables.pmi[:, mine].min(axis=1) if mine else np.zeros(u)
    pair_mean = tables.pmi[:, mine].mean(axis=1) if mine else np.zeros(u)
    counter = tables.cross_pmi[:, theirs].mean(axis=1) if theirs else np.zeros(u)
    return np.stack([np.log(lp), np.log(tp), roster, pair_min, pair_mean, counter], axis=1)


def pick_steps(game: GameData, tables: PickTables) -> list[Step]:
    draft = game.draft
    steps = []
    for k, step in enumerate(draft.steps):
        if step.kind != "pick":
            continue
        before = draft.steps[:k]
        legal = legal_mask(tables, set(game.locked_before) | {s.champion for s in before})
        team = step.team
        other = draft.red if team == draft.blue else draft.blue
        mine = [s.champion for s in before if s.kind == "pick" and s.team == team]
        theirs = [s.champion for s in before if s.kind == "pick" and s.team == other]
        features = slot_features(tables, game.region, game.patch, team, game.lineup.get(team) or [], mine, theirs)
        chosen = tables.ix.get(step.champion)
        steps.append(Step(game.series_id, game.game_id, game.number, k, team, legal, chosen, features))
    return steps


def top_k(scores: np.ndarray, legal: np.ndarray, k: int = TOP_K) -> np.ndarray:
    masked = np.where(legal, scores, -np.inf)
    order = np.lexsort((np.arange(len(scores)), -masked))
    return order[:k]


def hits(steps: list[Step], scores: list[np.ndarray]) -> tuple[np.ndarray, int]:
    out = np.zeros(len(steps))
    illegal = 0
    for i, (step, score) in enumerate(zip(steps, scores)):
        chosen = top_k(score, step.legal)
        illegal += int((~step.legal[chosen]).sum())
        out[i] = float(step.chosen is not None and step.chosen in chosen)
    return out, illegal


def series_accuracy(steps: list[Step], hit: np.ndarray) -> dict:
    by_series = defaultdict(list)
    for step, h in zip(steps, hit):
        by_series[step.series_id].append(h)
    return {sid: float(np.mean(v)) for sid, v in by_series.items()}


def equal_series(acc: dict) -> float:
    return float(np.mean(list(acc.values()))) if acc else 0.0


def baseline_scores(steps: list[Step]) -> tuple[list, list]:
    return [s.features[:, 0] for s in steps], [s.features[:, 1] for s in steps]


def tune_baselines(fit_games, dev_games, universe) -> BaselineParams:
    best_lp = None
    for k_lp in LP_GRID:
        tables = PickTables(fit_games, universe, BaselineParams(k_lp=k_lp))
        steps = [s for g in dev_games for s in pick_steps(g, tables)]
        acc = equal_series(series_accuracy(steps, hits(steps, baseline_scores(steps)[0])[0]))
        if best_lp is None or acc > best_lp[0] + 1e-12:
            best_lp = (acc, k_lp)
    best_team = None
    for k_team, k_tp in TEAM_GRID:
        tables = PickTables(fit_games, universe, BaselineParams(best_lp[1], k_team, k_tp))
        steps = [s for g in dev_games for s in pick_steps(g, tables)]
        acc = equal_series(series_accuracy(steps, hits(steps, baseline_scores(steps)[1])[0]))
        if best_team is None or acc > best_team[0] + 1e-12:
            best_team = (acc, k_team, k_tp)
    return BaselineParams(best_lp[1], best_team[1], best_team[2])


def stack(steps: list[Step]):
    x = np.stack([s.features for s in steps])
    legal = np.stack([s.legal for s in steps])
    chosen = np.array([s.chosen for s in steps])
    return x, legal, chosen


def trainable(steps: list[Step]) -> list[Step]:
    return [s for s in steps if s.chosen is not None and s.legal[s.chosen]]


@dataclass
class FrozenPolicy:
    params: BaselineParams
    model: ConditionalLogit
    l2: float
    fit_digest: str

    def probabilities(self, features: np.ndarray, legal: np.ndarray) -> np.ndarray:
        scores = np.where(legal, self.model.scores(features), -np.inf)
        weights = np.exp(scores - scores.max())
        return weights / weights.sum()

    def fingerprint(self) -> list:
        return [self.params.k_lp, self.params.k_team, self.params.k_team_patch, self.l2,
                [round(float(w), 6) for w in self.model.weights], self.fit_digest]


def fit_policy(train_games, dev_games, universe) -> FrozenPolicy:
    params = tune_baselines(train_games, dev_games, universe)
    tables = PickTables(train_games, universe, params)
    dev_steps = trainable([s for g in dev_games for s in pick_steps(g, tables)])
    series = sorted({s.series_id for s in dev_steps})
    fold = {sid: i % 2 for i, sid in enumerate(series)}
    best = None
    for l2 in LAMBDA_GRID:
        score = 0.0
        for f in (0, 1):
            fit = [s for s in dev_steps if fold[s.series_id] != f]
            held = [s for s in dev_steps if fold[s.series_id] == f]
            model = fit_conditional_logit(*stack(fit), l2)
            score += conditional_loglik(model, *stack(held))
        if best is None or score > best[0] + 1e-12:
            best = (score, l2)
    model = fit_conditional_logit(*stack(dev_steps), best[1])
    return FrozenPolicy(params, model, best[1], tables.digest())


@dataclass
class PolicyScore:
    steps: list
    model_hits: np.ndarray
    a_hits: np.ndarray
    b_hits: np.ndarray
    illegal_generated: int
    model_scores: list


def score_policy(frozen: FrozenPolicy, fit_games, games, universe) -> PolicyScore:
    tables = PickTables(fit_games, universe, frozen.params)
    steps = [s for g in games for s in pick_steps(g, tables)]
    model_scores = [frozen.model.scores(s.features) for s in steps]
    a_scores, b_scores = baseline_scores(steps)
    m, ill_m = hits(steps, model_scores)
    a, ill_a = hits(steps, a_scores)
    b, ill_b = hits(steps, b_scores)
    return PolicyScore(steps, m, a, b, ill_m + ill_a + ill_b, model_scores)


def universe_of(games: list[GameData], names_by_id: dict) -> list[str]:
    seen = Counter()
    for game in games:
        for step in game.draft.steps:
            seen[step.champion] += 1
    return sorted(set(seen) | set(names_by_id.values()))
