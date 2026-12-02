from __future__ import annotations

from dataclasses import dataclass, field

FIRST, SECOND = "F", "S"
DRAFT_ORDER = (
    ("ban", FIRST), ("ban", SECOND), ("ban", FIRST), ("ban", SECOND), ("ban", FIRST), ("ban", SECOND),
    ("pick", FIRST), ("pick", SECOND), ("pick", SECOND), ("pick", FIRST), ("pick", FIRST), ("pick", SECOND),
    ("ban", SECOND), ("ban", FIRST), ("ban", SECOND), ("ban", FIRST),
    ("pick", SECOND), ("pick", FIRST), ("pick", FIRST), ("pick", SECOND),
)
MAX_BEST_OF = 5


@dataclass(frozen=True)
class SeasonRules:
    first_pick_side: str | None
    fearless: str
    first_selection: bool


SEASON_RULES = {
    2025: SeasonRules(first_pick_side="blue", fearless="verify_from_drafts", first_selection=False),
    2026: SeasonRules(first_pick_side=None, fearless="declared", first_selection=True),
}


def rules_for(season: int) -> SeasonRules:
    return SEASON_RULES[season]


@dataclass(frozen=True)
class Step:
    kind: str
    team: str
    champion: str


@dataclass
class CanonicalDraft:
    steps: tuple
    first: str
    second: str
    blue: str
    red: str

    def picks(self, team: str | None = None) -> list[str]:
        return [s.champion for s in self.steps if s.kind == "pick" and (team is None or s.team == team)]

    def bans(self) -> list[str]:
        return [s.champion for s in self.steps if s.kind == "ban"]


def champion_key(champ, names_by_id: dict) -> str | None:
    if champ is None:
        return None
    cid, name = champ
    if name:
        return name.strip().lower()
    if cid is not None and cid in names_by_id:
        return names_by_id[cid]
    return None if cid is None else f"id:{cid}"


@dataclass
class DraftCheck:
    draft: CanonicalDraft | None
    reason: str | None
    roster_verified: bool = False
    stream_compared: bool = False


def canonicalize(record, season: int, names_by_id: dict) -> DraftCheck:
    rules = rules_for(season)
    raw = record.draft_actions
    if not raw:
        return DraftCheck(None, "missing_draft")
    if any(seq is None for seq, *_ in raw):
        return DraftCheck(None, "unordered_actions")
    ordered = sorted(raw, key=lambda a: a[0])
    if len({a[0] for a in ordered}) != len(ordered):
        return DraftCheck(None, "duplicate_sequence")
    steps = tuple(Step(kind, team, champion_key(champ, names_by_id)) for _, kind, team, champ in ordered)
    stream_compared = False
    if record.stream_draft:
        stream = tuple(Step(kind, team, champion_key(champ, names_by_id)) for kind, team, champ in record.stream_draft)
        if stream != steps:
            return DraftCheck(None, "stream_mismatch")
        stream_compared = True
    if len(steps) != len(DRAFT_ORDER):
        return DraftCheck(None, "incomplete" if len(steps) < len(DRAFT_ORDER) else "extra_actions")
    if any(s.champion is None or s.kind not in ("pick", "ban") for s in steps):
        return DraftCheck(None, "unknown_action")
    sides = {side: team for team, side in record.sides.items()}
    if set(sides) != {"blue", "red"} or len(record.sides) != 2:
        return DraftCheck(None, "sides_unknown")
    teams = set(record.sides)
    first = steps[0].team
    if {s.team for s in steps} != teams:
        return DraftCheck(None, "unknown_drafter")
    second = next(iter(teams - {first}))
    role = {first: FIRST, second: SECOND}
    if tuple((s.kind, role[s.team]) for s in steps) != DRAFT_ORDER:
        return DraftCheck(None, "order")
    if rules.first_pick_side is not None and record.sides[first] != rules.first_pick_side:
        return DraftCheck(None, "first_pick_side")
    champions = [s.champion for s in steps]
    if len(set(champions)) != len(champions):
        return DraftCheck(None, "duplicate_champion")
    draft = CanonicalDraft(steps, first, second, sides["blue"], sides["red"])
    roster_verified = False
    played = record.played
    if played and all(team in played for team in teams):
        keys = {team: [champion_key(c, names_by_id) for c in played[team]] for team in teams}
        if all(len(v) == 5 and None not in v for v in keys.values()):
            for team in teams:
                if sorted(keys[team]) != sorted(draft.picks(team)):
                    return DraftCheck(None, "roster_mismatch")
            roster_verified = True
    return DraftCheck(draft, None, roster_verified, stream_compared)


def legal_set(universe, locked: set, draft_so_far) -> set:
    taken = {s.champion for s in draft_so_far}
    return set(universe) - locked - taken


@dataclass
class SeriesGame:
    number: int
    draft: CanonicalDraft | None
    winner: str | None
    reason: str | None = None
    locked_before: frozenset = frozenset()
    entitlement: str | None = None


@dataclass
class SeriesLegality:
    games: list
    illegal: dict = field(default_factory=dict)


def check_series(games: list[SeriesGame], fearless: bool, best_of: int | None) -> SeriesLegality:
    needed = ((best_of or MAX_BEST_OF) + 1) // 2
    wins: dict[str, int] = {}
    locked: set = set()
    locks_known = True
    illegal: dict = {}
    expected = 1
    for game in sorted(games, key=lambda g: g.number):
        if game.number != expected:
            locks_known = False
        expected = game.number + 1
        if wins and max(wins.values()) >= needed:
            game.reason = game.reason or "past_termination"
        if game.draft is None:
            locks_known = False
            game.reason = game.reason or "draft_rejected"
        elif not locks_known:
            game.reason = game.reason or "locks_unknown"
        elif fearless and set(game.draft.picks()) & locked:
            game.reason = "fearless_violation"
        if game.reason in ("past_termination", "fearless_violation"):
            illegal[game.reason] = illegal.get(game.reason, 0) + 1
        game.locked_before = frozenset(locked) if fearless else frozenset()
        if game.draft is not None and fearless:
            locked |= set(game.draft.picks())
        if game.winner is not None:
            wins[game.winner] = wins.get(game.winner, 0) + 1
    return SeriesLegality(games, illegal)


def first_selection(games: list[SeriesGame], exceptions: dict | None = None) -> None:
    exceptions = exceptions or {}
    previous = None
    for game in sorted(games, key=lambda g: g.number):
        if game.number in exceptions:
            game.entitlement = exceptions[game.number]
        elif game.number == 1 or previous is None or previous.winner is None or previous.draft is None:
            game.entitlement = "unknown"
        else:
            loser = previous.draft.blue if previous.winner == previous.draft.red else previous.draft.red
            game.entitlement = loser
        previous = game


def choice_outcome(game: SeriesGame) -> dict:
    if game.draft is None or game.entitlement in (None, "unknown"):
        return {"holder": "unknown", "side": None, "order": None}
    if game.entitlement == "both":
        return {"holder": "exception_both", "side": None, "order": None}
    holder = game.entitlement
    return {"holder": "known", "side": "blue" if holder == game.draft.blue else "red",
            "order": "first" if holder == game.draft.first else "last"}
