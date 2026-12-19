import { CHAMPIONS, champ, type Role } from "./champions.ts";
import { legalNow, locksBefore, type Action, type GameRecord } from "./fearless.ts";
import { US } from "./history.ts";
import { predictPick } from "./policy.ts";
import { PATCH, sideTeam, type Branch, type Scenario } from "./scenario.ts";
import type { Lockable, Session } from "./session.ts";
import { banFor, evaluateBranch, openRoom, project, type World } from "./warroom.ts";

export function playedGame(world: World, from: Scenario, branch: Branch): GameRecord {
  const { game } = from;
  return {
    number: game.number,
    firstPick: game.firstPick,
    blueTeam: game.blueTeam,
    redTeam: game.redTeam,
    winner: game.us,
    actions: project(openRoom(world, from), branch).actions,
  };
}

function substitute(world: World, name: string, role: Role, taken: (n: string) => boolean): string {
  const natural = champ(name).role;
  const played = world.played[US][role] ?? {};
  const options = CHAMPIONS.filter((c) => c.role === natural && !taken(c.name)).map((c) => c.name);
  const best = options.sort((x, y) => (played[y] ?? 0) - (played[x] ?? 0) || x.localeCompare(y))[0];
  if (!best) throw new Error(`No legal stand-in for ${name}`);
  return best;
}

export function continueSeries(world: World, from: Scenario, branch: Branch, template: Scenario): Scenario {
  const played = playedGame(world, from, branch);
  const prior = [...template.prior.filter((g) => g.number < played.number), played];
  const room = openRoom(world, { ...template, prior });
  const locks = locksBefore(prior, template.game.number);
  const swaps = new Map<string, string>();
  const actions: Action[] = [];
  for (const authored of template.game.actions) {
    if (legalNow(actions, locks)(authored.champion)) {
      actions.push({ ...authored });
      continue;
    }
    const champion =
      authored.kind === "ban"
        ? banFor(room, actions, authored.side)
        : (() => {
            const ranked = predictPick(world.policy, { team: sideTeam(template, authored.side), side: authored.side, patch: PATCH, actions, legal: legalNow(actions, locks) });
            return (ranked.find((c) => c.role === authored.role) ?? ranked[0]).champion;
          })();
    swaps.set(authored.champion, champion);
    actions.push({ ...authored, champion });
  }
  const opening = new Set(actions.map((a) => a.champion));
  const branches = template.branches.map((b) => {
    const chosen: string[] = [];
    const now = b.now.map(([name, role]): [string, Role] => {
      const taken = (n: string) => locks.has(n) || opening.has(n) || chosen.includes(n);
      const pick = taken(name) ? substitute(world, name, role, taken) : name;
      chosen.push(pick);
      return [pick, role];
    });
    const intent = now.reduce((text, [pick], i) => text.split(b.now[i][0]).join(pick), b.intent);
    return { ...b, now, intent };
  });
  return {
    ...template,
    prior,
    game: { ...template.game, actions },
    ban: swaps.get(template.ban) ?? template.ban,
    branches,
    basis: branch.name,
  };
}

export function resolveScenario(world: World, scenarios: readonly Scenario[], session: Session, id: string): Scenario {
  const i = scenarios.findIndex((s) => s.id === id);
  const template = scenarios[i];
  const before = scenarios[i - 1];
  const locked = before && session.locked.get(before.id);
  if (!before || !locked) return template;
  return continueSeries(world, before, before.branches.find((b) => b.id === locked)!, template);
}

export const lockableIn = (world: World, scenarios: readonly Scenario[]): Lockable => (session, id, branch) => {
  const scenario = resolveScenario(world, scenarios, session, id);
  return evaluateBranch(openRoom(world, scenario), scenario.branches.find((b) => b.id === branch)!).supported;
};

export function carryBanner(s: Scenario, scenarios: readonly Scenario[]): string | null {
  const i = scenarios.findIndex((x) => x.id === s.id);
  if (i <= 0) return null;
  const from = scenarios[i - 1].game.number;
  return s.basis
    ? `Continuing from locked Game ${from} · ${s.basis}`
    : `Default Game ${s.game.number} preview · lock a Game ${from} line to carry it forward`;
}
