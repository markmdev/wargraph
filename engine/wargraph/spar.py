from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass

import numpy as np

from .diagnostic import Analysis
from .games import CLASSES, GameData
from .policy import PickTables, legal_mask, slot_features, top_k

PICKS = 10
LATE_GAME = 3
LAST_GAME = 5


class BadDraft(ValueError):
    pass


@dataclass(frozen=True)
class Slot:
    number: int
    team: str
    side: str
    real: str


@dataclass(frozen=True)
class SparGame:
    series: int
    game: GameData
    vault: dict
    carried: tuple[str, ...] = ()

    @property
    def slots(self) -> list[Slot]:
        d = self.game.draft
        picks = [s for s in d.steps if s.kind == "pick"]
        if self.carried:
            return [Slot(n, s.team, "blue" if s.team == d.blue else "red", "") for n, s in enumerate(picks, start=1)]
        return [Slot(n, s.team, "blue" if s.team == d.blue else "red", s.champion) for n, s in enumerate(picks, start=1)]

    @property
    def next_game(self) -> int | None:
        return self.game.number + 1 if LATE_GAME <= self.game.number < LAST_GAME else None

    @property
    def bans(self) -> list:
        if self.carried:
            return []
        return [(s.team, s.champion) for s in self.game.draft.steps if s.kind == "ban"]


@dataclass(frozen=True)
class Taken:
    slot: Slot
    champion: str
    probability: float
    rank: int


@dataclass(frozen=True)
class Refusal:
    champion: str
    kind: str
    team: str | None = None
    game: int | None = None


@dataclass
class Board:
    spar: SparGame
    taken: list
    refusal: Refusal | None
    clock: Slot | None
    options: list
    first_dragon: dict | None

    @property
    def picks(self) -> list[str]:
        return [t.champion for t in self.taken]


def late_games(a: Analysis) -> tuple[list[GameData], bool]:
    clean = [g for g in a.holdout if g.clean]
    late = [g for g in clean if g.fearless and g.number >= LATE_GAME]
    return (late, True) if late else (clean, False)


def vault_of(game: GameData, earlier: list[GameData]) -> dict:
    vault = {}
    for prior in sorted(earlier, key=lambda g: g.number):
        if prior.number >= game.number:
            continue
        for team in (prior.draft.blue, prior.draft.red):
            for champ in prior.draft.picks(team):
                if champ in game.locked_before:
                    vault[champ] = (prior.number, team)
    return vault


def make_carried_game(base_spar: SparGame, game_number: int, vault: dict, carried: tuple[str, ...]) -> SparGame:
    g = base_spar.game
    carried_game = GameData(
        series_id=g.series_id,
        game_id=f"{g.series_id}-{game_number}",
        number=game_number,
        entry=g.entry,
        order=g.order,
        patch=g.patch,
        region=g.region,
        draft=g.draft,
        winner=None,
        label=None,
        label_reason="carried",
        lineup=g.lineup,
        played={},
        reason=None,
        locked_before=frozenset(vault.keys()),
        fearless=True,
    )
    return SparGame(base_spar.series, carried_game, vault, carried=carried)


class Sparring:
    def __init__(self, a: Analysis):
        self.universe = a.universe
        self.policy = a.policy
        self.macro = a.macro
        self.tables = PickTables(a.pre_train + a.pre_dev, a.universe, a.policy.params)
        games, self.late = late_games(a)
        drafted = defaultdict(list)
        for g in a.games:
            if g.draft is not None:
                drafted[g.series_id].append(g)
        by_series = defaultdict(list)
        for g in sorted(games, key=lambda g: g.order):
            by_series[g.series_id].append(g)
        self.series = []
        self.games = {}
        for n, (sid, members) in enumerate(by_series.items(), start=1):
            spars = [SparGame(n, g, vault_of(g, drafted[sid])) for g in sorted(members, key=lambda g: g.number)]
            self.series.append(spars)
            self.games.update({(n, s.game.number): s for s in spars})

    def find(self, series: int, number: int) -> SparGame | None:
        return self.games.get((series, number))

    def resolve(self, series: int, number: int, carried: list[str]) -> SparGame | None:
        games, rest = divmod(len(carried), PICKS)
        spar = self.find(series, number - games)
        if rest or spar is None:
            return None
        for start in range(0, len(carried), PICKS):
            if spar.next_game is None:
                return None
            board = self.board(spar, carried[start:start + PICKS])
            if board.refusal is not None:
                raise BadDraft(f"The carried Game {spar.game.number} draft breaks Fearless rules at {board.refusal.champion}")
            spar = self.carry(board)
        return spar

    def carry(self, board: Board) -> SparGame:
        spar = board.spar
        vault = dict(spar.vault)
        vault.update({t.champion: (spar.game.number, t.slot.team) for t in board.taken})
        return make_carried_game(spar, spar.next_game, vault, spar.carried + tuple(board.picks))

    def referee(self, spar: SparGame, taken: list[Taken], champion: str) -> Refusal | None:
        if champion in spar.vault:
            number, team = spar.vault[champion]
            return Refusal(champion, "vault", team, number)
        for team, banned in spar.bans:
            if banned == champion:
                return Refusal(champion, "banned", team)
        for t in taken:
            if t.champion == champion:
                return Refusal(champion, "picked", t.slot.team)
        return None

    def policy_view(self, spar: SparGame, slot: Slot, taken: list[Taken]) -> tuple[np.ndarray, np.ndarray]:
        g = spar.game
        unavailable = set(spar.vault.keys()) | {c for _, c in spar.bans} | {t.champion for t in taken}
        mine = [t.champion for t in taken if t.slot.team == slot.team]
        theirs = [t.champion for t in taken if t.slot.team != slot.team]
        features = slot_features(self.tables, g.region, g.patch, slot.team, g.lineup.get(slot.team) or [], mine, theirs)
        legal = legal_mask(self.tables, unavailable)
        return self.policy.probabilities(features, legal), legal

    def board(self, spar: SparGame, picks: list[str]) -> Board:
        unknown = [c for c in picks if c not in self.tables.ix]
        if unknown:
            raise BadDraft(f"Unknown champion key: {unknown[0]}")
        if len(picks) > PICKS:
            raise BadDraft(f"A draft has {PICKS} picks; this link has {len(picks)}")
        slots = spar.slots
        taken, refusal = [], None
        for slot, champion in zip(slots, picks):
            refusal = self.referee(spar, taken, champion)
            if refusal is not None:
                break
            p, _ = self.policy_view(spar, slot, taken)
            chosen = p[self.tables.ix[champion]]
            taken.append(Taken(slot, champion, float(chosen), int((p > chosen).sum()) + 1))
        if len(taken) < PICKS:
            clock = slots[len(taken)]
            p, legal = self.policy_view(spar, clock, taken)
            order = top_k(p, legal, int(legal.sum()))
            options = [(self.universe[i], float(p[i])) for i in order]
            return Board(spar, taken, refusal, clock, options, None)
        d = spar.game.draft
        base, model = self.macro.predict(spar.game.region, spar.game.patch, d.blue, d.red,
                                         [t.champion for t in taken if t.slot.team == d.blue],
                                         [t.champion for t in taken if t.slot.team == d.red])
        first_dragon = {"baseline": dict(zip(CLASSES, map(float, base))), "model": dict(zip(CLASSES, map(float, model)))}
        return Board(spar, taken, refusal, None, [], first_dragon)
