from __future__ import annotations

import csv
import hashlib
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

CUTOFF = "2026-03-27T00:00:00Z"
EXPECTED_SERIES = 745
LEAGUES = ("lck", "lec", "lcs", "lta")


@dataclass(frozen=True)
class SeriesEntry:
    series_id: str
    event: str
    scheduled: str
    feed: str
    league: str
    season: int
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


def league_of(event: str) -> str:
    head = event.strip().lower()
    for league in LEAGUES:
        if head.startswith(league):
            return league
    return "other"


def season_of(event: str, scheduled: str) -> int:
    for token in event.replace("-", " ").split():
        if token.isdigit() and len(token) == 4 and token.startswith("20"):
            return int(token)
    return int(scheduled[:4])


def split_of(event: str, scheduled: str) -> str:
    text = event.lower()
    season = season_of(event, scheduled)
    if season < 2026:
        return "train"
    if scheduled < CUTOFF:
        return "dev"
    if "lcs" in text and "promotion" in text:
        return "promotion"
    if text.startswith("lec") and "spring" in text:
        return "holdout"
    if text.startswith("lcs") and ("split 2" in text or "split 3" in text):
        return "holdout"
    return "unused"


@dataclass
class PackIndex:
    series: list
    games: dict
    names_by_id: dict
    selection_hash: str


def load_index(pack: Path) -> PackIndex:
    series = []
    for row in read_csv(pack / "lol" / "series.csv"):
        event, scheduled = row.get("event", ""), row.get("scheduled_start", "")
        series.append(SeriesEntry(row["series_id"], event, scheduled, row.get("file", ""), league_of(event),
                                  season_of(event, scheduled), split_of(event, scheduled)))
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
    return PackIndex(series, dict(games), names, digest)


def patch_name(value: str) -> str:
    parts = [p for p in str(value).split(".") if p.isdigit()]
    if len(parts) < 2:
        return "unknown"
    major, minor = int(parts[0]), int(parts[1])
    if major < 20:
        major += 10
    return f"{major}.{minor:02d}"
