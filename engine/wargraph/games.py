from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass, field

from .draft import CanonicalDraft, SeriesGame, canonicalize, champion_key, check_series, choice_outcome, first_selection, rules_for
from .feed import CUT_SECONDS, FRESH_SECONDS, SeriesFeed
from .index import PackIndex, SeriesEntry, patch_name

CLASSES = ("blue", "red", "neither")
FLAG = {True: "true", False: "false", None: "blank"}
FEARLESS_EVENT_SHARE = 0.95
REGION = {"lck": "lck", "lec": "lec", "lcs": "na", "lta north": "na", "lta south": "sa", "lta cross": "cross"}


def region_of(event: str) -> str:
    text = event.lower()
    for prefix, region in REGION.items():
        if text.startswith(prefix):
            return region
    return "other"


@dataclass
class GameData:
    series_id: str
    game_id: str
    number: int
    entry: SeriesEntry
    order: tuple
    patch: str
    region: str
    draft: CanonicalDraft | None
    winner: str | None
    label: int | None
    label_reason: str
    lineup: dict
    played: dict
    reason: str | None = None
    locked_before: frozenset = frozenset()
    fearless: bool = True
    choice: dict = field(default_factory=dict)
    gold: dict | None = None
    gold_semantics: bool = False

    @property
    def split(self) -> str:
        return self.entry.split

    @property
    def clean(self) -> bool:
        return self.draft is not None and self.reason is None

    @property
    def scored(self) -> bool:
        return self.clean and self.label is not None


def dragon_label(record, sides: dict) -> tuple[int | None, str]:
    live = [d for d in record.dragons if not d[2]]
    if live:
        clock, team, _, player = live[0]
        if team is None and player is not None:
            team = record.player_team.get(player)
        if team is None or team not in sides:
            return None, "dragon_team_unknown"
        if clock is None:
            if any(c is not None and c <= CUT_SECONDS for c, *_ in live[1:]):
                clock = CUT_SECONDS
            else:
                return None, "dragon_clock_unknown"
        if clock <= CUT_SECONDS:
            side = sides[team]
            return (CLASSES.index(side), "dragon_by_cut") if side in ("blue", "red") else (None, "dragon_side_unknown")
        return 2, "first_dragon_after_cut"
    if record.final_clock is not None and record.final_clock >= CUT_SECONDS:
        return 2, "no_dragon_by_cut"
    if record.finished and record.final_clock is not None:
        return 2, "ended_before_cut"
    return None, "game_clock_unknown"


def gold_at_cut(record) -> tuple[dict | None, bool]:
    steps = record.gold_monotonic_steps + record.gold_decreasing_steps
    cumulative = steps > 0 and record.gold_decreasing_steps / steps <= 0.01
    cut = record.gold_cut
    if not cut or CUT_SECONDS - cut["seconds"] > FRESH_SECONDS:
        return None, cumulative
    return cut, cumulative


@dataclass
class Assembly:
    games: list
    candidates: int
    counters: Counter
    reasons: Counter
    label_reasons: Counter
    format_by_event: dict
    roster_verified: int
    stream_compared: int


def fearless_events(drafts_by_series: dict, index: PackIndex) -> dict:
    by_event = defaultdict(lambda: [0, 0])
    for entry in index.series:
        drafts = drafts_by_series.get(entry.series_id) or []
        if len(drafts) < 2:
            continue
        seen: set = set()
        repeat = False
        for draft in drafts:
            picks = set(draft.picks())
            repeat = repeat or bool(picks & seen)
            seen |= picks
        by_event[entry.event][0] += 1
        by_event[entry.event][1] += int(repeat)
    formats = {}
    for entry in index.series:
        rules = rules_for(entry.season)
        if rules.fearless == "declared":
            formats[entry.event] = "fearless"
            continue
        multi, repeats = by_event.get(entry.event, (0, 0))
        clean_share = 1.0 if multi == 0 else (multi - repeats) / multi
        formats[entry.event] = "fearless" if clean_share >= FEARLESS_EVENT_SHARE else "standard"
    return formats


def find_record(feed: SeriesFeed | None, session: int, game_id: str):
    if feed is None:
        return None
    exact = feed.games.get((session, game_id))
    if exact is not None:
        return exact
    same_id = [r for (s, gid), r in feed.games.items() if gid == game_id and not r.rolled_back]
    return same_id[0] if len(same_id) == 1 else None


def assemble(index: PackIndex, feeds: dict) -> Assembly:
    counters = Counter()
    reasons = Counter()
    label_reasons = Counter()
    staged = []
    drafts_pre = defaultdict(list)
    roster_verified = stream_compared = 0
    candidates = 0
    for entry in index.series:
        feed: SeriesFeed | None = feeds.get(entry.series_id)
        rows = sorted(index.games.get(entry.series_id, []), key=lambda r: (r.session, r.game_number))
        if feed is None:
            counters["series_missing_feed"] += 1
        indexed = set()
        series_games = []
        for row in rows:
            counters[f"games_csv_finished_{FLAG[row.finished]}"] += 1
            counters[f"games_csv_session_valid_{FLAG[row.session_valid]}"] += 1
            finished = row.finished if row.finished is not None else bool(row.winner)
            if not finished:
                counters["games_csv_unfinished"] += 1
                continue
            if row.session_valid is False:
                counters["games_csv_invalid_session"] += 1
                continue
            candidates += 1
            indexed.add((row.session, row.game_id))
            record = find_record(feed, row.session, row.game_id)
            if record is None or record.rolled_back:
                reasons["feed_game_missing"] += 1
                counters["games_csv_rows_without_feed_game"] += 1
                continue
            check = canonicalize(record, entry.season, index.names_by_id)
            draft, reason = check.draft, check.reason or record.rejected
            if check.draft is not None and record.rejected:
                draft = None
            roster_verified += int(check.roster_verified)
            stream_compared += int(check.stream_compared)
            winner = row.winner or record.winner
            if record.winner and row.winner and record.winner != row.winner:
                reason, draft = "winner_mismatch", None
            sides = dict(record.sides)
            label, label_reason = dragon_label(record, sides)
            label_reasons[label_reason] += 1
            gold, cumulative = gold_at_cut(record)
            lineup = record.lineup
            played = {team: [None if c is None else champion_key(c, index.names_by_id) for c in champs]
                      for team, champs in record.played.items()}
            number = row.game_number or record.number or 0
            data = GameData(entry.series_id, row.game_id, number, entry,
                            (row.started_at or entry.scheduled, entry.series_id, number),
                            patch_name(row.patch or record.patch), region_of(entry.event), draft, winner, label,
                            label_reason, lineup, played, reason, gold=gold, gold_semantics=cumulative)
            series_games.append(data)
            if draft is not None and entry.split in ("train", "dev"):
                drafts_pre[entry.series_id].append(draft)
        if feed is not None:
            for key, record in feed.games.items():
                if key not in indexed and record.finished and not record.rolled_back:
                    counters["feed_games_not_indexed"] += 1
            counters.update({f"feed.{k}": v for k, v in feed.counters.items()})
        staged.append((entry, feed, series_games))

    formats = fearless_events(drafts_pre, index)
    games = []
    for entry, feed, series_games in staged:
        fearless = formats[entry.event] == "fearless"
        wrapped = [SeriesGame(g.number, g.draft, g.winner, g.reason) for g in series_games]
        check_series(wrapped, fearless, feed.format_best_of if feed is not None else None)
        first_selection(wrapped)
        for data, wrap in zip(series_games, wrapped):
            data.reason = wrap.reason if data.draft is not None else (data.reason or "draft_rejected")
            data.locked_before = wrap.locked_before
            data.fearless = fearless
            if rules_for(entry.season).first_selection:
                data.choice = choice_outcome(wrap)
            if data.reason is not None:
                reasons[data.reason] += 1
            games.append(data)
    games.sort(key=lambda g: g.order)
    return Assembly(games, candidates, counters, reasons, label_reasons, formats, roster_verified, stream_compared)
