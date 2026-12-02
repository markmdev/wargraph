from __future__ import annotations

import io
import json
import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

import zstandard

CUT_SECONDS = 840
FRESH_SECONDS = 30
GOLD_WINDOW = (CUT_SECONDS - FRESH_SECONDS, CUT_SECONDS)
EARNED_FIELDS = ("totalMoneyEarned", "moneyEarned", "totalGoldEarned", "goldEarned", "earnedGold")
DRAGON_TARGET = re.compile(r"^slay.*(dragon|drake)$", re.IGNORECASE)
SEQ = re.compile(rb'"sequenceNumber"\s*:\s*(\d+)')
CLOCK = re.compile(rb'"currentSeconds"\s*:\s*(-?\d+(?:\.\d+)?)')
OCCURRED = re.compile(rb'"occurredAt"\s*:\s*"([^"]+)"')
ENVELOPE_ID = re.compile(rb'"id"\s*:\s*"([^"]+)"')
MUST_PARSE = (b'"includesFullState":true', b'"includesFullState": true', b"-game", b"-character", b"slay", b"-series",
              b"grid-")
CLOCK_KEY = b'"currentSeconds"'


def stream_lines(path: Path):
    with open(path, "rb") as raw:
        reader = zstandard.ZstdDecompressor().stream_reader(raw, read_across_frames=True)
        for line in io.BufferedReader(reader, buffer_size=1 << 20):
            if line.strip():
                yield line


def to_ms(timestamp: str) -> int:
    return round(datetime.fromisoformat(timestamp.replace("Z", "+00:00")).timestamp() * 1000)


def champion(obj) -> tuple | None:
    if not isinstance(obj, dict):
        return None
    cid = obj.get("id")
    name = obj.get("name")
    if cid is None and not name:
        return None
    return (None if cid is None else str(cid), None if not name else str(name))


def clock_of(game_state: dict) -> tuple[float, bool] | None:
    clock = game_state.get("clock") if isinstance(game_state, dict) else None
    if not isinstance(clock, dict):
        return None
    seconds = clock.get("currentSeconds")
    if isinstance(seconds, bool) or not isinstance(seconds, (int, float)):
        return None
    return float(seconds), clock.get("ticking") is not False


def number(value) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value)


@dataclass
class GameRecord:
    game_id: str
    session: int
    epoch: int
    number: int | None = None
    finished: bool = False
    rolled_back: bool = False
    rejected: str | None = None
    patch: str = ""
    sides: dict = field(default_factory=dict)
    winner: str | None = None
    draft_actions: list = field(default_factory=list)
    stream_draft: list = field(default_factory=list)
    played: dict = field(default_factory=dict)
    lineup: dict = field(default_factory=dict)
    dragons: list = field(default_factory=list)
    final_clock: float | None = None
    anchor: tuple | None = None
    gold_obs: dict = field(default_factory=dict)
    gold_field: str | None = None
    gold_cut: dict = field(default_factory=dict)
    gold_monotonic_steps: int = 0
    gold_decreasing_steps: int = 0
    player_team: dict = field(default_factory=dict)
    started: bool = False


@dataclass
class SeriesFeed:
    games: dict
    session_valid: dict
    format_best_of: int | None
    counters: Counter


class LolFeedParser:
    def __init__(self, counters: Counter):
        self.counters = counters
        self.games: dict[tuple, GameRecord] = {}
        self.session = 0
        self.epoch = 0
        self.last_sequence: int | None = None
        self.current: GameRecord | None = None
        self.seen_envelopes: set = set()
        self.seen_events: dict = {}
        self.session_valid: dict[int, bool] = {}
        self.best_of: int | None = None
        self.final_states: dict[int, dict] = {}

    def parse(self, lines) -> SeriesFeed:
        for line in lines:
            self.line(line)
        for session, state in self.final_states.items():
            self.apply_final(session, state)
        return SeriesFeed(self.games, self.session_valid, self.best_of, self.counters)

    def line(self, line: bytes):
        self.counters["envelopes"] += 1
        head_end = line.find(b'"events"')
        head = line[:head_end] if head_end > 0 else line[:400]
        if not any(marker in line for marker in MUST_PARSE):
            if self.sequence_check(head, line):
                self.cheap_clock(line, head)
            return
        envelope = json.loads(line)
        self.counters["envelopes_parsed"] += 1
        if not self.sequence_check(head, line):
            return
        t = to_ms(envelope["occurredAt"])
        for event in envelope.get("events") or []:
            self.event(event, t)

    def sequence_check(self, head: bytes, line: bytes) -> bool:
        match = SEQ.search(head)
        envelope_id = ENVELOPE_ID.search(head)
        starts_feed = b"grid-started-feed" in line
        if envelope_id is not None:
            key = hash(envelope_id.group(1))
            if key in self.seen_envelopes:
                self.counters["duplicate_envelopes_skipped"] += 1
                return False
            self.seen_envelopes.add(key)
        if match is None or starts_feed:
            if starts_feed and match is not None:
                self.last_sequence = int(match.group(1))
            return True
        sequence = int(match.group(1))
        if self.last_sequence is not None and sequence < self.last_sequence:
            self.epoch += 1
            self.counters["sequence_resets"] += 1
            if self.current is not None and not self.current.finished:
                self.current.rejected = self.current.rejected or "sequence_reset"
        elif self.last_sequence is not None and sequence == self.last_sequence:
            self.counters["sequence_repeats"] += 1
        self.last_sequence = sequence
        return True

    def cheap_clock(self, line: bytes, head: bytes):
        game = self.current
        if game is None:
            return
        at = line.find(CLOCK_KEY)
        match = CLOCK.match(line, at) if at >= 0 else None
        if match is None:
            return
        seconds = float(match.group(1))
        occurred = OCCURRED.search(head)
        if occurred is None:
            return
        t = to_ms(occurred.group(1).decode())
        game.anchor = (t, seconds, b'"ticking":false' not in line)
        game.final_clock = seconds if game.final_clock is None else max(game.final_clock, seconds)
        self.counters["clock_observations"] += 1
        if GOLD_WINDOW[0] - 60 <= seconds <= GOLD_WINDOW[1] + 15:
            envelope = json.loads(line)
            for event in envelope.get("events") or []:
                state = event.get("seriesState") or {}
                for game_state in state.get("games") or []:
                    if isinstance(game_state, dict) and game_state.get("id") == game.game_id:
                        self.observe_gold(game, game_state, seconds)

    def ensure(self, game_id: str) -> GameRecord:
        key = (self.session, game_id)
        game = self.games.get(key)
        if game is None:
            game = GameRecord(game_id, self.session, self.epoch)
            if any(gid == game_id and s < self.session for s, gid in self.games):
                game.rejected = "cross_session_merge"
                self.counters["cross_session_events"] += 1
            self.games[key] = game
            self.counters["games_seen_in_state_first"] += 1
        return game

    def game_for(self, event: dict) -> GameRecord | None:
        target = event.get("target") or {}
        if target.get("type") == "game" and target.get("id") is not None:
            self.counters["game_by_target"] += 1
            return self.ensure(str(target["id"]))
        games = [g for g in (event.get("seriesState") or {}).get("games") or [] if isinstance(g, dict) and g.get("id") is not None]
        if len(games) == 1:
            self.counters["game_by_single_state_game"] += 1
            return self.ensure(str(games[0]["id"]))
        if games:
            open_games = [g for g in games if g.get("finished") is not True]
            self.counters["game_by_open_state_game"] += 1
            return self.ensure(str((open_games or games)[-1]["id"]))
        if self.current is not None:
            self.counters["game_by_current"] += 1
        return self.current

    def event(self, event: dict, t: int):
        event_type = str(event.get("type") or "")
        actor = event.get("actor") or {}
        target = event.get("target") or {}
        action = str(event.get("action") or "")
        undo = action.startswith("!")
        kind = (actor.get("type"), action.lstrip("!"), target.get("type"))
        event_id = event.get("id")
        if event_id is not None:
            identity = (event_type, actor.get("id"), target.get("id"), t)
            previous = self.seen_events.get(event_id)
            if previous is not None:
                if previous == identity:
                    self.counters["duplicate_events_skipped"] += 1
                else:
                    self.counters["conflicting_event_ids"] += 1
                    game = self.game_for(event)
                    if game is not None:
                        game.rejected = game.rejected or "conflicting_event"
                return
            self.seen_events[event_id] = identity
        self.counters[f"events.{event_type}" if len(event_type) <= 60 else "events.other"] += 1
        if kind == ("grid", "started", "feed"):
            self.session += 1
            self.current = None
            self.last_sequence = None
            self.seen_envelopes = set()
        state = event.get("seriesState") or {}
        if not isinstance(state, dict):
            state = {}
        if event.get("includesFullState"):
            self.final_states[self.session] = state
            self.counters["full_states"] += 1
            if "valid" in state:
                self.session_valid[self.session] = state["valid"] is not False
            self.read_format(state)
        if kind == ("grid", "started", "feed"):
            return
        if kind == ("series", "started", "game"):
            self.start_game(target.get("id"), undo)
            if not undo:
                self.absorb_all(state, t)
            return
        game = self.game_for(event)
        if game is None:
            self.counters["events_outside_game"] += 1
            return
        if game.epoch != self.epoch:
            game.rejected = game.rejected or "sequence_reset"
            self.counters["events_after_sequence_reset"] += 1
            return
        if game.rejected == "cross_session_merge":
            return
        if not game.finished and not game.rolled_back:
            self.current = game
        self.absorb_all(state, t)

        if kind in (("team", "picked", "character"), ("team", "banned", "character")):
            if not game.started:
                self.counters["draft_events_before_game_start"] += 1
            entry = ("pick" if kind[1] == "picked" else "ban", str(actor.get("id")), champion({**(target.get("state") or {}), "id": target.get("id")}))
            if undo:
                for i in range(len(game.stream_draft) - 1, -1, -1):
                    if game.stream_draft[i] == entry:
                        game.stream_draft.pop(i)
                        self.counters["reversed_draft_actions"] += 1
                        break
            else:
                game.stream_draft.append(entry)
            return
        if kind[1] == "completed" and isinstance(kind[2], str) and DRAGON_TARGET.match(kind[2]):
            self.dragon(game, event, actor, undo, t)
            return
        if kind == ("series", "ended", "game"):
            game.finished = not undo
            return
        if kind == ("team", "won", "game"):
            game.winner = None if undo else str(actor.get("id"))

    def read_format(self, state: dict):
        fmt = state.get("format")
        text = json.dumps(fmt) if isinstance(fmt, (dict, str)) else ""
        found = re.search(r"(?:best[- ]?of[- ]?|bo)(\d)", text, re.IGNORECASE)
        if found:
            self.best_of = int(found.group(1))
            self.counters["format_seen"] += 1

    def dragon(self, game: GameRecord, event: dict, actor: dict, undo: bool, t: int):
        self.counters["dragon_events"] += 1
        player = None
        team = None
        if actor.get("type") == "team":
            team = str(actor.get("id"))
        else:
            player = str(actor.get("id"))
            actor_state = actor.get("state") or {}
            team_obj = actor_state.get("team")
            found_team = actor_state.get("teamId") or (team_obj.get("id") if isinstance(team_obj, dict) else None)
            team = None if found_team is None else str(found_team)
        clock = None
        source = "stale"
        for game_state in (event.get("seriesState") or {}).get("games") or []:
            if isinstance(game_state, dict) and str(game_state.get("id")) == game.game_id:
                found = clock_of(game_state)
                if found is not None:
                    clock, source = found[0], "direct"
        if clock is None and game.anchor is not None:
            anchor_t, anchor_s, ticking = game.anchor
            age = (t - anchor_t) / 1000
            if 0 <= age <= FRESH_SECONDS:
                clock, source = anchor_s + (age if ticking else 0.0), "anchored"
        self.counters[f"dragon_clock.{source}"] += 1
        if undo:
            for i in range(len(game.dragons) - 1, -1, -1):
                c, tm, reversed_, pl = game.dragons[i]
                if not reversed_ and ((player is not None and pl == player) or (player is None and tm == team)):
                    game.dragons[i] = (c, tm, True, pl)
                    self.counters["reversed_dragons"] += 1
                    return
            return
        game.dragons.append((clock, team, False, player))

    def start_game(self, game_id, undo: bool):
        if game_id is None:
            return
        key = (self.session, str(game_id))
        if undo:
            game = self.ensure(str(game_id))
            game.rolled_back = True
            self.counters["rolled_back_game_starts"] += 1
            if self.current is game:
                self.current = None
            return
        existing = self.games.get(key)
        if existing is not None and existing.started:
            self.counters["games_restarted_in_session"] += 1
            existing.epoch = self.epoch
            existing.rejected = None
            existing.rolled_back = False
            existing.stream_draft.clear()
            existing.dragons.clear()
            existing.gold_obs.clear()
            existing.finished = False
            self.current = existing
            return
        game = self.ensure(str(game_id))
        game.started = True
        self.current = game

    def absorb_all(self, state: dict, t: int):
        for game_state in state.get("games") or []:
            if not isinstance(game_state, dict) or game_state.get("id") is None:
                continue
            game = self.games.get((self.session, str(game_state["id"])))
            if game is None or game.rolled_back:
                continue
            self.absorb(game, game_state, t)

    def absorb(self, game: GameRecord, game_state: dict, t: int | None, order: int | None = None):
        seq = game_state.get("sequenceNumber")
        if isinstance(seq, (int, str)) and str(seq).isdigit():
            game.number = int(seq)
        elif order is not None and game.number is None:
            game.number = order + 1
        if "finished" in game_state:
            game.finished = bool(game_state["finished"])
        version = game_state.get("titleVersion")
        if isinstance(version, dict) and version.get("name"):
            game.patch = str(version["name"])
        found = clock_of(game_state)
        if found is not None:
            if t is not None:
                game.anchor = (t, found[0], found[1])
            game.final_clock = found[0] if game.final_clock is None else max(game.final_clock, found[0])
            if t is not None:
                self.observe_gold(game, game_state, found[0])
        actions = []
        for action in game_state.get("draftActions") or []:
            if not isinstance(action, dict):
                continue
            seq_value = action.get("sequenceNumber")
            actions.append((int(seq_value) if str(seq_value).lstrip("-").isdigit() else None, str(action.get("type")),
                            str((action.get("drafter") or {}).get("id")), champion(action.get("draftable"))))
        if actions:
            game.draft_actions = actions
        for team_state in game_state.get("teams") or []:
            if not isinstance(team_state, dict) or team_state.get("id") is None:
                continue
            team_id = str(team_state["id"])
            if team_state.get("side"):
                game.sides[team_id] = str(team_state["side"])
            if team_state.get("won") is True:
                game.winner = team_id
            players = [p for p in team_state.get("players") or [] if isinstance(p, dict) and p.get("id") is not None]
            for p in players:
                game.player_team[str(p["id"])] = team_id
            if len(players) == 5:
                game.lineup[team_id] = [str(p["id"]) for p in players]
                champs = [champion(p.get("character")) for p in players]
                if all(c is not None for c in champs):
                    game.played[team_id] = champs

    def observe_gold(self, game: GameRecord, game_state: dict, seconds: float):
        values = {}
        for team_state in game_state.get("teams") or []:
            if not isinstance(team_state, dict) or "id" not in team_state:
                continue
            team_id = str(team_state["id"])
            value, name = None, None
            for key in EARNED_FIELDS:
                if number(team_state.get(key)) is not None:
                    value, name = number(team_state[key]), f"team.{key}"
                    break
            if value is None:
                players = [p for p in team_state.get("players") or [] if isinstance(p, dict)]
                for key in EARNED_FIELDS:
                    nums = [number(p.get(key)) for p in players]
                    if len(players) == 5 and all(n is not None for n in nums):
                        value, name = sum(nums), f"player.{key}"
                        break
            if value is None:
                continue
            game.gold_field = game.gold_field or name
            previous = game.gold_obs.get(team_id)
            if previous is not None and seconds >= previous[1]:
                if value + 1e-6 < previous[0]:
                    game.gold_decreasing_steps += 1
                else:
                    game.gold_monotonic_steps += 1
            game.gold_obs[team_id] = (value, seconds)
            values[team_id] = value
        if GOLD_WINDOW[0] <= seconds <= GOLD_WINDOW[1] and len(values) == 2:
            game.gold_cut = {"seconds": seconds, "values": values}

    def apply_final(self, session: int, state: dict):
        for order, game_state in enumerate(state.get("games") or []):
            if not isinstance(game_state, dict) or game_state.get("id") is None:
                continue
            key = (session, str(game_state["id"]))
            game = self.games.get(key)
            if game is None:
                game = GameRecord(str(game_state["id"]), session, self.epoch)
                self.games[key] = game
                self.counters["games_only_in_final_state"] += 1
            if game.rolled_back:
                continue
            self.absorb(game, game_state, None, order)


def parse_series(path: Path) -> SeriesFeed:
    counters = Counter()
    return LolFeedParser(counters).parse(stream_lines(path))
