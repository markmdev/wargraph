from __future__ import annotations

import hashlib

from .synthetic import SyntheticPack

MIN_CANARY_LENGTH = 6


def _hashes(value: str) -> list[str]:
    encoded = value.encode()
    return [hashlib.sha256(encoded).hexdigest()[:16], hashlib.md5(encoded).hexdigest()[:16],
            hashlib.sha1(encoded).hexdigest()[:16]]


def canaries_for(pack: SyntheticPack) -> set[str]:
    root = pack.root
    found = {str(root), str(root.resolve()), root.name + "/lol"}
    for champion in pack.world.champions:
        found.update({champion.name, champion.name.lower(), champion.cid})
    for team in pack.world.teams.values():
        found.update({team.tid, team.name})
        for player in team.players:
            found.update({player.pid, player.name})
    for plan in pack.series:
        rel, lines = pack.feeds[plan.series_id]
        found.update({plan.series_id, rel})
        for game in plan.games:
            found.add(game.game_id)
        for envelope in lines[::41]:
            found.update({envelope["occurredAt"], envelope["id"]})
            for event in envelope["events"]:
                found.add(event["id"])
    found.update(h for value in list(found) for h in _hashes(value))
    return {c for c in found if len(c) >= MIN_CANARY_LENGTH}


def scan(text: str, canaries: set[str]) -> int:
    return sum(1 for canary in canaries if canary in text)
