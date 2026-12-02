from __future__ import annotations

import csv
import hashlib
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

SYNTHETIC_MARKER = "wargraph-synthetic.json"


@dataclass(frozen=True)
class SeriesEntry:
    series_id: str
    event: str
    scheduled: str
    feed: str
    league: str
    season: int
    era: int
    split: str


@dataclass(frozen=True)
class GameRow:
    series_id: str
    game_id: str
    game_number: int
    patch: str
    started_at: str
    finished: bool | None
    winner: str
    sides: tuple
    session: int
    session_valid: bool | None


def read_csv(path: Path, title: str = "lol") -> list[dict]:
    with open(path, newline="", encoding="utf-8") as handle:
        return [row for row in csv.DictReader(handle) if row.get("title", title) == title]


def parse_bool(value) -> bool | None:
    text = str(value if value is not None else "").strip().lower()
    if text in {"true", "1", "yes", "t", "y"}:
        return True
    if text in {"false", "0", "no", "f", "n"}:
        return False
    return None


def season_of(event: str, scheduled: str) -> int:
    for token in event.replace("-", " ").split():
        if token.isdigit() and len(token) == 4 and token.startswith("20"):
            return int(token)
    return int(scheduled[:4])


def starter_split(event: str, scheduled: str) -> str:
    text = event.lower()
    if season_of(event, scheduled) < 2026:
        return "train"
    if scheduled < STARTER.cutoff:
        return "dev"
    if "lcs" in text and "promotion" in text:
        return "promotion"
    if text.startswith("lec") and "spring" in text:
        return "holdout"
    if text.startswith("lcs") and ("split 2" in text or "split 3" in text):
        return "holdout"
    return "unused"


def invented_split(event: str, scheduled: str) -> str:
    text = event.lower()
    if season_of(event, scheduled) < 2029:
        return "train"
    if scheduled < INVENTED.cutoff:
        return "dev"
    if text.startswith("meridian promotion"):
        return "promotion"
    if text.startswith(("apex spring", "meridian split")):
        return "holdout"
    return "unused"


@dataclass(frozen=True)
class Protocol:
    name: str
    cutoff: str
    expected_series: int
    eras: dict
    leagues: tuple
    regions: dict
    focus_league: str
    focus_name: str
    holdout_definition: str
    promotion_definition: str
    holdout_text: str
    promotion_name: str
    split_rule: Callable[[str, str], str]

    def split_of(self, event: str, scheduled: str) -> str:
        return self.split_rule(event, scheduled)

    def league_of(self, event: str) -> str:
        head = event.strip().lower()
        return next((league for league in self.leagues if head.startswith(league)), "other")

    def region_of(self, event: str) -> str:
        text = event.lower()
        return next((region for prefix, region in self.regions.items() if text.startswith(prefix)), "other")

    def era_of(self, season: int) -> int:
        return self.eras[season]

    @property
    def train_season(self) -> int:
        return min(self.eras)

    @property
    def cutoff_day(self) -> str:
        return self.cutoff[:10]


STARTER = Protocol(
    name="starter", cutoff="2026-03-27T00:00:00Z", expected_series=745, eras={2025: 2025, 2026: 2026},
    leagues=("lck", "lec", "lcs", "lta"),
    regions={"lck": "lck", "lec": "lec", "lcs": "na", "lta north": "na", "lta south": "sa", "lta cross": "cross"},
    focus_league="lcs", focus_name="LCS", holdout_definition="lec_spring_2026_and_lcs_split_2_3_2026",
    promotion_definition="lcs_promotion_2026_reported_separately", holdout_text="LEC Spring 2026 + LCS Splits 2–3 2026",
    promotion_name="LCS Promotion 2026", split_rule=starter_split)
INVENTED = Protocol(
    name="invented", cutoff="2029-03-24T00:00:00Z", expected_series=600, eras={2028: 2025, 2029: 2026},
    leagues=("apex", "meridian", "corsair", "tidal", "crossroads"),
    regions={"apex": "apex", "meridian": "meridian", "corsair": "corsair", "tidal": "tidal", "crossroads": "cross"},
    focus_league="meridian", focus_name="Meridian", holdout_definition="apex_spring_2029_and_meridian_split_2029",
    promotion_definition="meridian_promotion_2029_reported_separately",
    holdout_text="Apex Spring 2029 + Meridian Split 2029 (invented)", promotion_name="Meridian Promotion 2029",
    split_rule=invented_split)
PROTOCOLS = (STARTER, INVENTED)


def protocol_for(pack: Path) -> Protocol:
    return INVENTED if (pack / SYNTHETIC_MARKER).exists() else STARTER


def protocol_by_definition(holdout_definition: str) -> Protocol:
    return next(p for p in PROTOCOLS if p.holdout_definition == holdout_definition)


@dataclass
class PackIndex:
    series: list
    games: dict
    names_by_id: dict
    selection_hash: str
    protocol: Protocol


def load_index(pack: Path) -> PackIndex:
    protocol = protocol_for(pack)
    series = []
    for row in read_csv(pack / "lol" / "series.csv"):
        event, scheduled = row.get("event", ""), row.get("scheduled_start", "")
        season = season_of(event, scheduled)
        series.append(SeriesEntry(row["series_id"], event, scheduled, row.get("file", ""), protocol.league_of(event),
                                  season, protocol.era_of(season), protocol.split_of(event, scheduled)))
    series.sort(key=lambda s: (s.scheduled, s.series_id))
    digest = hashlib.sha256("\n".join(f"{s.series_id}:{s.split}" for s in series).encode()).hexdigest()[:16]
    wanted = {s.series_id for s in series}
    games = defaultdict(list)
    for row in read_csv(pack / "meta" / "games.csv"):
        if row.get("series_id") not in wanted:
            continue
        games[row["series_id"]].append(GameRow(
            row["series_id"], row.get("game_id", ""), int(row.get("game_number")) if str(row.get("game_number") or "").strip().isdigit() else 0, row.get("patch", ""),
            row.get("started_at", ""), parse_bool(row.get("finished")), row.get("winner_team_id", ""),
            ((row.get("team1_id"), row.get("team1_side")), (row.get("team2_id"), row.get("team2_side"))),
            int(row.get("session") or 1) if str(row.get("session") or "1").strip().isdigit() else 1,
            parse_bool(row.get("session_valid"))))
    names = {}
    characters = pack / "meta" / "characters.csv"
    if characters.exists():
        for row in read_csv(characters):
            if row.get("character_id") and row.get("name"):
                names[row["character_id"]] = row["name"].strip().lower()
    return PackIndex(series, dict(games), names, digest, protocol)


def patch_name(value: str) -> str:
    parts = [p for p in str(value).split(".") if p.isdigit()]
    if len(parts) < 2:
        return "unknown"
    major, minor = int(parts[0]), int(parts[1])
    if major < 20:
        major += 10
    return f"{major}.{minor:02d}"
