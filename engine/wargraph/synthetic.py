from __future__ import annotations

import csv
import json
import math
import random
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path

import zstandard

from .draft import DRAFT_ORDER, FIRST, rules_for
from .index import INVENTED, SYNTHETIC_MARKER

SEED = 20261202
ERAS = {2025: 2025, 2026: 2026, **INVENTED.eras}
ROLES = ("top", "jungle", "mid", "bot", "support")
EVENTS = (
    ("Corsair Cup 2028", 30, "2028-01-15", "2028-02-23", "corsair", (0.05, 0.75, 0.20)),
    ("Apex Winter 2028", 45, "2028-01-18", "2028-03-02", "apex", (0.80, 0.10, 0.10)),
    ("Tidal Split 1 2028", 18, "2028-01-25", "2028-02-10", "tidal", (0.0, 0.8, 0.2)),
    ("Crossroads Invitational 2028", 6, "2028-02-15", "2028-02-23", "cross", (0.0, 0.6, 0.4)),
    ("Apex Spring 2028", 44, "2028-03-29", "2028-06-08", "apex", (0.0, 0.75, 0.25)),
    ("Corsair Split 2 2028", 78, "2028-04-02", "2028-06-15", "corsair", (0.0, 0.85, 0.15)),
    ("Tidal Split 2 2028", 60, "2028-04-05", "2028-06-15", "tidal", (0.3, 0.6, 0.1)),
    ("Meridian Split 2028", 40, "2028-04-05", "2028-06-15", "meridian", (0.3, 0.6, 0.1)),
    ("Corsair Split 3 2028", 55, "2028-07-23", "2028-09-28", "corsair", (0.0, 0.7, 0.3)),
    ("Tidal Split 3 2028", 20, "2028-07-26", "2028-09-07", "tidal", (0.0, 0.6, 0.4)),
    ("Apex Summer 2028", 24, "2028-08-02", "2028-09-28", "apex", (0.0, 0.6, 0.4)),
    ("Apex Winter 2029", 62, "2029-01-13", "2029-02-25", "apex", (0.75, 0.15, 0.10)),
    ("Meridian Opening 2029", 18, "2029-01-20", "2029-02-25", "meridian", (0.0, 0.6, 0.4)),
    ("Apex Spring 2029", 60, "2029-03-31", "2029-06-10", "apex", (0.0, 0.7, 0.3)),
    ("Meridian Split 2029", 30, "2029-04-07", "2029-09-29", "meridian", (0.0, 0.45, 0.55)),
    ("Meridian Promotion 2029", 10, "2029-10-04", "2029-10-11", "meridian", (0.0, 0.3, 0.7)),
)
LEAGUE_TEAMS = (("corsair", 10), ("apex", 10), ("meridian", 8), ("tidal", 8))
CROSS_LEAGUES = ("meridian", "tidal")
STANDARD_DRAFT_EVENTS = ("Crossroads Invitational 2028",)
SYLLABLES = ("zqx", "vor", "ael", "thy", "mor", "kai", "sel", "dru", "nyx", "oph", "rak", "lum", "vex", "ith", "gar",
             "sol", "eon", "qua", "brin", "tor")


def champion_names(rng: random.Random, count: int) -> list[str]:
    names = set()
    while len(names) < count:
        names.add("Zq" + "".join(rng.choice(SYLLABLES) for _ in range(2)).capitalize())
    return sorted(names)


@dataclass
class Champion:
    cid: str
    name: str
    role: str
    tempo: float


@dataclass
class Player:
    pid: str
    name: str
    role: str
    pool: dict


@dataclass
class Team:
    tid: str
    name: str
    league: str
    strength: float
    players: list
    ban_bias: list = field(default_factory=list)


@dataclass
class World:
    champions: list
    by_role: dict
    teams: dict
    meta: dict


def build_world(rng: random.Random) -> World:
    names = champion_names(rng, 110)
    champions = []
    for i, name in enumerate(names):
        role = ROLES[i % 5]
        champions.append(Champion(str(1000 + i * 7), name, role, rng.gauss(0.0, 0.55)))
    by_role = {r: [c for c in champions if c.role == r] for r in ROLES}
    teams = {}
    pid = 7_300_000
    for league, count in LEAGUE_TEAMS:
        for k in range(count):
            tid = str(4_810_000 + len(teams) * 13)
            players = []
            for role in ROLES:
                pid += 17
                options = by_role[role]
                favourites = rng.sample(options, 7)
                pool = {c.cid: w for c, w in zip(favourites, (6.0, 4.5, 3.5, 2.5, 1.8, 1.2, 0.8))}
                players.append(Player(str(pid), f"Zqxplayer{pid}", role, pool))
            teams[tid] = Team(tid, f"Zqx {league.capitalize()} Owls {k}", league, rng.gauss(0.0, 0.7), players,
                              [c.cid for c in rng.sample(champions, 12)])
    meta = {}
    for season in (2025, 2026, *INVENTED.eras):
        for patch in range(1, 25):
            meta[(season, patch)] = {c.cid: math.exp(rng.gauss(0.0, 0.45)) for c in champions}
    return World(champions, by_role, teams, meta)


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + f"{dt.microsecond // 1000:03d}Z"


def patch_of(day: datetime) -> tuple[int, int]:
    return day.year, min(24, max(1, (day.timetuple().tm_yday // 15) + 1))


def softmax_pick(rng: random.Random, weights: dict) -> str:
    items = sorted(weights.items())
    total = sum(w for _, w in items)
    r = rng.random() * total
    for key, w in items:
        r -= w
        if r <= 0:
            return key
    return items[-1][0]


@dataclass
class GamePlan:
    game_id: str
    number: int
    blue: str
    red: str
    first: str
    steps: list
    winner: str
    dragons: list
    patch: tuple
    start: datetime
    duration: int
    variant: set = field(default_factory=set)
    discarded: list = field(default_factory=list)


def simulate_draft(rng: random.Random, world: World, first: str, second: str, locked: set, patch: tuple,
                   fearless: bool) -> list:
    meta = world.meta[patch]
    taken: set = set()
    filled = {first: {}, second: {}}
    steps = []
    champion = {c.cid: c for c in world.champions}
    for kind, who in DRAFT_ORDER:
        team_id = first if who == FIRST else second
        other = second if team_id == first else first
        team = world.teams[team_id]
        blocked = taken | (locked if fearless else set())
        if kind == "ban":
            target = world.teams[other]
            scores = {}
            for p in target.players:
                if p.role in filled[other]:
                    continue
                for cid, w in p.pool.items():
                    if cid not in blocked:
                        scores[cid] = scores.get(cid, 0.0) + w * meta[cid]
            for cid in team.ban_bias:
                if cid not in blocked:
                    scores[cid] = scores.get(cid, 0.0) + 1.5 * meta[cid]
            if not scores:
                scores = {c.cid: meta[c.cid] for c in world.champions if c.cid not in blocked}
            choice = softmax_pick(rng, {k: v ** 2 for k, v in scores.items()})
        else:
            options = {}
            for p in team.players:
                if p.role in filled[team_id]:
                    continue
                for c in world.by_role[p.role]:
                    if c.cid in blocked:
                        continue
                    weight = (p.pool.get(c.cid, 0.0) + 0.15) * meta[c.cid]
                    options[c.cid] = weight
            choice = softmax_pick(rng, {k: v ** 1.6 for k, v in options.items()})
            filled[team_id][champion[choice].role] = choice
        taken.add(choice)
        steps.append((kind, team_id, choice))
    return steps


def simulate_dragons(rng: random.Random, world: World, blue: str, red: str, steps: list, signal: bool = True) -> list:
    champion = {c.cid: c for c in world.champions}
    tempo_b = sum(champion[c].tempo for k, t, c in steps if k == "pick" and t == blue)
    tempo_r = sum(champion[c].tempo for k, t, c in steps if k == "pick" and t == red)
    strength = world.teams[blue].strength - world.teams[red].strength
    if not signal:
        tempo_b = tempo_r = strength = 0.0
    logits = {"blue": 0.95 * (tempo_b - tempo_r) + 0.25 * strength + 0.1,
              "red": -0.95 * (tempo_b - tempo_r) - 0.25 * strength,
              "neither": -1.0 - 0.55 * (tempo_b + tempo_r)}
    z = sum(math.exp(v) for v in logits.values())
    r = rng.random()
    outcome = "neither"
    for k, v in logits.items():
        r -= math.exp(v) / z
        if r <= 0:
            outcome = k
            break
    if outcome == "neither":
        first_time = rng.uniform(845, 1100) if rng.random() < 0.85 else None
        holder = blue if rng.random() < 0.5 else red
    else:
        first_time = rng.uniform(300, 835)
        holder = blue if outcome == "blue" else red
    dragons = []
    if first_time is not None:
        dragons.append((round(first_time, 1), holder))
        t = first_time
        while t + 330 < 1700:
            t += rng.uniform(300, 420)
            dragons.append((round(t, 1), blue if rng.random() < 0.5 else red))
    return dragons


@dataclass
class SeriesPlan:
    series_id: str
    event: str
    league: str
    scheduled: datetime
    best_of: int
    teams: tuple
    games: list
    valid: bool = True
    variant: set = field(default_factory=set)


def plan_series(rng: random.Random, world: World, sid: str, event: str, league: str, scheduled: datetime,
                best_of: int, home: str, away: str, dragon_signal: bool = True) -> SeriesPlan:
    season = scheduled.year
    fearless = event not in STANDARD_DRAFT_EVENTS
    needed = best_of // 2 + 1
    wins = {home: 0, away: 0}
    locked: set = set()
    games = []
    blue = home if rng.random() < 0.5 else away
    start = scheduled
    number = 0
    while max(wins.values()) < needed:
        number += 1
        red = away if blue == home else home
        if not rules_for(ERAS[season]).first_selection:
            first = blue
        else:
            first = blue if rng.random() < 0.45 else red
        second = red if first == blue else blue
        patch = patch_of(scheduled)
        steps = simulate_draft(rng, world, first, second, locked, patch, fearless)
        locked |= {c for k, _, c in steps if k == "pick"}
        strength = world.teams[blue].strength - world.teams[red].strength + 0.15
        winner = blue if rng.random() < 1 / (1 + math.exp(-strength)) else red
        wins[winner] += 1
        dragons = simulate_dragons(rng, world, blue, red, steps, dragon_signal)
        duration = rng.randint(1500, 2300)
        games.append(GamePlan(f"{sid}-g{number}-{rng.randrange(16**8):08x}", number, blue, red, first, steps,
                              winner, dragons, patch, start, duration))
        start = start + timedelta(seconds=duration + 1800)
        loser = red if winner == blue else blue
        blue = loser if rng.random() < 0.7 else winner
    return SeriesPlan(sid, event, league, scheduled, best_of, (home, away), games)


class FeedWriter:
    def __init__(self, plan: SeriesPlan, world: World, rng: random.Random):
        self.plan = plan
        self.world = world
        self.rng = rng
        self.lines: list[dict] = []
        self.sequence = 0
        self.event_counter = 0
        self.names = {c.cid: c.name for c in world.champions}

    def envelope(self, t: datetime, events: list, sequence: int | None = None) -> dict:
        self.sequence += 1
        env = {"id": f"env-{self.plan.series_id}-{len(self.lines):06d}", "correlationId": f"cor-{len(self.lines)}",
               "occurredAt": iso(t), "seriesId": self.plan.series_id,
               "sequenceNumber": self.sequence if sequence is None else sequence, "events": events}
        self.lines.append(env)
        return env

    def event(self, etype: str, actor: dict, action: str, target: dict, state: dict, full: bool = False) -> dict:
        self.event_counter += 1
        return {"id": f"evt-{self.plan.series_id}-{self.event_counter:06d}", "type": etype, "actor": actor,
                "action": action, "target": target, "seriesState": state, "seriesStateDelta": {},
                "includesFullState": full}

    def team_state(self, game: GamePlan, tid: str, final: bool, clock: float) -> dict:
        team = self.world.teams[tid]
        picks = [c for k, t, c in game.steps if k == "pick" and t == tid]
        champion = {c.cid: c for c in self.world.champions}
        by_role = {champion[c].role: c for c in picks}
        players = []
        for p in team.players:
            entry = {"id": p.pid, "name": p.name}
            if final:
                cid = by_role.get(p.role)
                entry["character"] = {"id": cid, "name": self.names[cid]} if cid else None
                entry["totalMoneyEarned"] = round(500 + clock * 6.5)
            players.append(entry)
        state = {"id": tid, "name": team.name, "side": "blue" if tid == game.blue else "red", "players": players,
                 "money": 2500}
        if final:
            state["won"] = tid == game.winner
        return state

    def game_state(self, game: GamePlan, final: bool, clock: float, actions: list) -> dict:
        return {"id": game.game_id, "sequenceNumber": game.number, "finished": final,
                "titleVersion": {"name": f"{game.patch[0] - 2010}.{game.patch[1]}"},
                "clock": {"id": "clock", "type": "gameClock", "ticking": not final, "currentSeconds": round(clock)},
                "teams": [self.team_state(game, game.blue, final, clock), self.team_state(game, game.red, final, clock)],
                "draftActions": [{"id": f"da-{game.game_id}-{i}", "sequenceNumber": str(i), "type": k,
                                  "drafter": {"id": t, "type": "team"},
                                  "draftable": {"id": c, "type": "character", "name": self.names[c]}}
                                 for i, (k, t, c) in enumerate(actions, start=1)]}

    def full_state(self, upto: list, current: GamePlan | None, final_current: bool, clock: float,
                   unmarked: bool = False) -> dict:
        strip = "unmarked_full_state" in self.plan.variant and not unmarked
        games = [self.game_state(g, True, g.duration, [] if strip else self.draft_record(g)) for g in upto]
        if current is not None:
            actions = self.draft_record(current) if final_current and not strip else []
            games.append(self.game_state(current, final_current, clock, actions))
        return {"id": self.plan.series_id, "valid": self.plan.valid, "started": True, "finished": False,
                "format": {"id": f"best-of-{self.plan.best_of}", "nameShortened": f"Bo{self.plan.best_of}"},
                "teams": [{"id": t, "name": self.world.teams[t].name} for t in self.plan.teams], "games": games}

    @staticmethod
    def draft_record(game: GamePlan) -> list:
        if "missing_draft" in game.variant:
            return []
        if "keeps_discarded_lobby" in game.variant:
            return game.discarded
        if "swapped_bans" in game.variant:
            steps = list(game.steps)
            steps[2], steps[3] = steps[3], steps[2]
            return steps
        if "nineteen_actions" in game.variant:
            return game.steps[:-1]
        return game.steps

    def partial(self, game: GamePlan, extra: dict) -> dict:
        games = [{"id": game.game_id, **extra}]
        if "multi_game_partials" in self.plan.variant:
            games = [{"id": g.game_id} for g in self.plan.games[:game.number - 1]] + games
        return {"id": self.plan.series_id, "games": games}

    def write_game(self, game: GamePlan, done: list):
        t0 = game.start
        actor_grid = {"type": "series", "id": self.plan.series_id, "state": {}}
        target = {"type": "game", "id": game.game_id, "state": {}}
        start_first = "draft_before_start" not in self.plan.variant
        if start_first:
            self.envelope(t0, [self.event("series-started-game", actor_grid, "started", target,
                                          self.full_state(done, game, False, 0.0), full=True)])
        t = t0 + timedelta(seconds=5)
        lobbies = [game.discarded, None] if game.discarded and "keeps_discarded_lobby" not in game.variant else [None]
        if "keeps_discarded_lobby" in game.variant:
            lobbies = [None]
        for lobby in lobbies:
            steps = lobby if lobby is not None else game.steps
            for kind, tid, cid in steps:
                t += timedelta(seconds=25)
                verb = "picked" if kind == "pick" else "banned"
                self.envelope(t, [self.event(f"team-{verb}-character", {"type": "team", "id": tid, "state": {}}, verb,
                                             {"type": "character", "id": cid, "state": {"name": self.names[cid]}},
                                             self.partial(game, {}))])
            if lobby is not None:
                for kind, tid, cid in reversed(steps):
                    t += timedelta(seconds=1)
                    verb = "picked" if kind == "pick" else "banned"
                    self.envelope(t, [self.event(f"team-!{verb}-character", {"type": "team", "id": tid, "state": {}},
                                                 f"!{verb}", {"type": "character", "id": cid,
                                                              "state": {"name": self.names[cid]}},
                                                 self.partial(game, {}))])
            if lobby is None and "sequence_reset" in game.variant:
                self.sequence = max(1, self.sequence - 40)
        if "missing_draft" in game.variant:
            self.lines = [e for e in self.lines if not any("character" in ev["type"] and ev["seriesState"].get("games", [{}])[-1].get("id") == game.game_id for ev in e["events"])]
        if not start_first:
            self.envelope(t + timedelta(seconds=30), [self.event("series-started-game", actor_grid, "started", target,
                                                                 self.full_state(done, game, False, 0.0), full=True)])
        live = t + timedelta(seconds=60)
        ticks = [s for s in range(30, game.duration, 30)]
        dragon_iter = list(game.dragons)
        for s in ticks:
            while dragon_iter and dragon_iter[0][0] <= s:
                when, holder = dragon_iter.pop(0)
                self.write_dragon(game, live, when, holder)
            players = []
            for tid in (game.blue, game.red):
                players.append({"id": tid, "money": 1200 + (s % 700),
                                "players": [{"id": p.pid, "totalMoneyEarned": round(500 + s * 6.5 + (40 if tid == game.blue else 0) * (s / 600))}
                                            for p in self.world.teams[tid].players]})
            clock = {"id": "clock", "type": "gameClock", "ticking": True, "currentSeconds": s}
            p = self.world.teams[game.blue].players[s % 5]
            self.envelope(live + timedelta(seconds=s), [self.event(
                "player-completed-increaseLevel", {"type": "player", "id": p.pid, "state": {}}, "completed",
                {"type": "increaseLevel", "id": "level", "state": {}},
                self.partial(game, {"clock": clock, "teams": players}))])
        for when, holder in dragon_iter:
            self.write_dragon(game, live, when, holder)
        end = live + timedelta(seconds=game.duration)
        team_actor = {"type": "team", "id": game.winner, "state": {}}
        self.envelope(end, [self.event("team-won-game", team_actor, "won", target, self.partial(game, {}))])
        done.append(game)
        self.envelope(end + timedelta(seconds=1), [self.event(
            "series-ended-game", actor_grid, "ended", target, self.full_state(done[:-1], game, True, game.duration),
            full=True)])

    def write_dragon(self, game: GamePlan, live: datetime, when: float, holder: str):
        slayer = self.world.teams[holder].players[1]
        extra = {} if "dragon_without_clock" in game.variant else {
            "clock": {"id": "clock", "type": "gameClock", "ticking": True, "currentSeconds": round(when)}}
        event = self.event("player-completed-slayDragon", {"type": "player", "id": slayer.pid, "state": {"name": slayer.name}},
                           "completed", {"type": "slayDragon", "id": "dragon", "state": {}}, self.partial(game, extra))
        self.envelope(live + timedelta(seconds=when), [event])
        if "reversed_dragon" in game.variant and when == game.dragons[0][0]:
            other = game.red if holder == game.blue else game.blue
            undo = self.event("player-!completed-slayDragon", {"type": "player", "id": slayer.pid, "state": {}},
                              "!completed", {"type": "slayDragon", "id": "dragon", "state": {}}, self.partial(game, extra))
            self.envelope(live + timedelta(seconds=when + 2), [undo])
            re_slayer = self.world.teams[other].players[1]
            redo = self.event("player-completed-slayDragon", {"type": "player", "id": re_slayer.pid, "state": {}},
                              "completed", {"type": "slayDragon", "id": "dragon", "state": {}},
                              self.partial(game, {"clock": {"currentSeconds": round(when + 3), "ticking": True}}))
            self.envelope(live + timedelta(seconds=when + 3), [redo])

    def write(self) -> list[dict]:
        start = self.plan.games[0].start - timedelta(minutes=10)
        grid = {"type": "grid", "id": "grid", "state": {}}
        feed = {"type": "feed", "id": "feed", "state": {}}
        self.envelope(start, [self.event("grid-started-feed", grid, "started", feed, {})])
        done: list = []
        for game in self.plan.games:
            if "rolled_back_attempt" in game.variant:
                ghost = f"{game.game_id}-abandoned"
                tgt = {"type": "game", "id": ghost, "state": {}}
                actor = {"type": "series", "id": self.plan.series_id, "state": {}}
                self.envelope(game.start - timedelta(minutes=5), [self.event("series-started-game", actor, "started", tgt, self.partial(game, {}))])
                self.envelope(game.start - timedelta(minutes=4), [self.event("series-!started-game", actor, "!started", tgt, self.partial(game, {}))])
            self.write_game(game, done)
        end = self.plan.games[-1].start + timedelta(seconds=self.plan.games[-1].duration + 300)
        final = self.full_state(done, None, False, 0.0)
        final["finished"] = True
        winner_wins = {}
        for g in done:
            winner_wins[g.winner] = winner_wins.get(g.winner, 0) + 1
        champ = max(winner_wins, key=winner_wins.get)
        self.envelope(end, [self.event("team-won-series", {"type": "team", "id": champ, "state": {}}, "won",
                                       {"type": "series", "id": self.plan.series_id, "state": {}}, final, full=True)])
        if "unmarked_full_state" in self.plan.variant:
            synced = self.full_state(done, None, False, 0.0, unmarked=True)
            synced["finished"] = True
            self.envelope(end + timedelta(seconds=1), [self.event(
                "series-synced-state", {"type": "series", "id": self.plan.series_id, "state": {}}, "synced",
                {"type": "state", "id": self.plan.series_id, "state": {}}, synced, full=True)])
        self.envelope(end + timedelta(seconds=2), [self.event("grid-ended-feed", grid, "ended", feed, {})])
        if "duplicate_replay" in self.plan.variant:
            self.lines.extend(json.loads(json.dumps(e)) for e in self.lines[30:45])
        if "second_invalid_session" in self.plan.variant:
            self.sequence = 0
            later = end + timedelta(days=3)
            self.envelope(later, [self.event("grid-started-feed", grid, "started", feed, {})])
            fragment = {"id": self.plan.series_id, "valid": False, "games": [], "teams": [], "format": {}}
            self.envelope(later + timedelta(seconds=1), [self.event("series-started-series", {"type": "series", "id": self.plan.series_id, "state": {}}, "started", {"type": "series", "id": self.plan.series_id, "state": {}}, fragment, full=True)])
            self.envelope(later + timedelta(seconds=2), [self.event("grid-ended-feed", grid, "ended", feed, {})])
        return self.lines


def best_of_for(rng: random.Random, mix: tuple, position: float) -> int:
    bo1, bo3, bo5 = mix
    if position >= 1 - bo5:
        return 5
    return 1 if rng.random() < bo1 / max(1e-9, bo1 + bo3) else 3


def write_zst(path: Path, lines: list[dict]):
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = "".join(json.dumps(line, separators=(",", ":")) + "\n" for line in lines).encode()
    path.write_bytes(zstandard.ZstdCompressor(level=3).compress(payload))


@dataclass
class SyntheticPack:
    root: Path
    world: World
    series: list
    feeds: dict


PLANTED = {
    "missing_draft": 2, "keeps_discarded_lobby": 1, "remade_lobby": 1, "swapped_bans": 1, "nineteen_actions": 1,
    "dragon_without_clock": 3, "reversed_dragon": 2, "rolled_back_attempt": 1, "sequence_reset": 1,
}


LAYOUTS = {"draft_before_start": 2, "multi_game_partials": 2, "unmarked_full_state": 5}


def plant(rng: random.Random, plans: list[SeriesPlan], world: World):
    for i, plan in enumerate(plans):
        for layout, every in LAYOUTS.items():
            if i % every == 0:
                plan.variant.add(layout)
    by_event = lambda prefix: [p for p in plans if p.event.startswith(prefix)]
    versus = by_event("Apex Winter 2029")
    versus[3].games[0].variant.add("missing_draft")
    versus[9].games[0].variant.add("missing_draft")
    versus[14].games[-1].variant.add("swapped_bans")
    versus[20].games[0].variant.add("nineteen_actions")
    lcs1 = by_event("Meridian Opening 2029")
    final = lcs1[-1]
    late = final.games[min(3, len(final.games) - 1)]
    late.variant.add("keeps_discarded_lobby")
    late.discarded = reversed_lobby(late)
    remade = by_event("Apex Spring 2029")[5].games[0]
    remade.variant.add("remade_lobby")
    remade.discarded = reversed_lobby(remade)
    for p in by_event("Meridian Split 2029")[:3]:
        p.games[0].variant.add("dragon_without_clock")
    for p in by_event("Apex Spring 2029")[10:12]:
        p.games[0].variant.add("reversed_dragon")
    by_event("Corsair Split 2 2028")[4].games[0].variant.add("rolled_back_attempt")
    reset = by_event("Tidal Split 2 2028")[6]
    reset.games[0].variant.add("sequence_reset")
    lcs_one = by_event("Meridian Opening 2029")[0]
    lcs_one.variant.add("second_invalid_session")
    by_event("Apex Winter 2028")[2].variant.add("duplicate_replay")
    by_event("Tidal Split 1 2028")[1].valid = False


def reversed_lobby(game: GamePlan) -> list:
    return [(k, game.red if t == game.blue else game.blue, c) for k, t, c in game.steps]


def build_pack(root: Path, seed: int = SEED, dragon_signal: bool = True) -> SyntheticPack:
    rng = random.Random(seed)
    world = build_world(rng)
    plans = []
    sid = 2_710_000
    leagues = {league: [] for league, _ in LEAGUE_TEAMS}
    for tid, team in world.teams.items():
        leagues[team.league].append(tid)
    for event, count, first, last, league, mix in EVENTS:
        d0 = datetime.fromisoformat(first + "T17:00:00+00:00")
        d1 = datetime.fromisoformat(last + "T17:00:00+00:00")
        span = (d1 - d0).total_seconds()
        for i in range(count):
            sid += 37
            scheduled = d0 + timedelta(seconds=span * i / max(1, count - 1)) + timedelta(hours=(i % 3) * 3)
            pool = [t for name in CROSS_LEAGUES for t in leagues[name]] if league == "cross" else leagues[league]
            home, away = rng.sample(pool, 2)
            best_of = best_of_for(rng, mix, i / count)
            plans.append(plan_series(rng, world, str(sid), event, league, scheduled, best_of, home, away, dragon_signal))
    plant(rng, plans, world)
    feeds = {}
    rows, game_rows = [], []
    for plan in plans:
        writer = FeedWriter(plan, world, rng)
        lines = writer.write()
        rel = f"lol/events_{plan.series_id}_grid.jsonl.zst"
        write_zst(root / rel, lines)
        feeds[plan.series_id] = (rel, lines)
        names = [world.teams[t].name for t in plan.teams]
        rows.append({"series_id": plan.series_id, "event": plan.event, "stage": "Regular Season",
                     "scheduled_start": iso(plan.scheduled).replace(".000Z", "Z"), "teams": f"{names[0]} vs {names[1]}",
                     "file": rel, "ability_supplement": ""})
        for g in plan.games:
            t1, t2 = g.blue, g.red
            game_rows.append({"title": "lol", "series_id": plan.series_id, "game_id": g.game_id, "game_number": g.number,
                              "map": "", "patch": f"{g.patch[0] - 2010}.{g.patch[1]}", "started_at": iso(g.start),
                              "finished": "true", "winner_team_id": g.winner, "team1_id": t1,
                              "team1_name": world.teams[t1].name, "team1_side": "blue", "team1_score": int(g.winner == t1),
                              "team2_id": t2, "team2_name": world.teams[t2].name, "team2_side": "red",
                              "team2_score": int(g.winner == t2), "session": 1,
                              "session_valid": "true" if plan.valid else "false"})
    (root / "lol").mkdir(parents=True, exist_ok=True)
    (root / "meta").mkdir(parents=True, exist_ok=True)
    with open(root / "lol" / "series.csv", "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    with open(root / "meta" / "games.csv", "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(game_rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(game_rows)
    with open(root / "meta" / "characters.csv", "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=["title", "character_id", "name", "games_played"], lineterminator="\n")
        writer.writeheader()
        for c in world.champions:
            writer.writerow({"title": "lol", "character_id": c.cid, "name": c.name, "games_played": 0})
    (root / SYNTHETIC_MARKER).write_text(json.dumps({"generator": "wargraph synthetic", "protocol": INVENTED.name,
                                                     "seed": seed, "note": "Invented teams, champions and games."}) + "\n")
    return SyntheticPack(root, world, plans, feeds)
