import { CHAMPIONS, ROLES, ROLE_LABEL, playsRole, type Role } from "./champions.ts";
import { bandText, bucketCount } from "./cohort.ts";
import { DRAFT_ORDER, checkDraft, legalNow, locksBefore, other, stepAt, type Action, type Side, type Verdict } from "./fearless.ts";
import { buildHistory, THEM, US, type History, type HistoryGame } from "./history.ts";
import { baselineCohort, macroCohort, type MacroCohort } from "./macro.ts";
import { fitPolicy, predictPick, teamRate, type Candidate, type Policy } from "./policy.ts";
import { futureGames, PATCH, sideTeam, type Branch, type Scenario } from "./scenario.ts";

export const COMFORT_GAMES = 10;

export interface World {
  history: History;
  policy: Policy;
  pools: Record<string, Record<Role, string[]>>;
  played: Record<string, Record<Role, Record<string, number>>>;
  g5: { rate: number; band: string; nBand: string };
}

export interface Room {
  world: World;
  scenario: Scenario;
  locks: Set<string>;
  baseline: MacroCohort;
}

function playedCounts(games: readonly HistoryGame[]): Record<string, Record<Role, Record<string, number>>> {
  const out: Record<string, Record<Role, Record<string, number>>> = {};
  for (const g of games) {
    for (const a of g.actions) {
      if (a.kind !== "pick" || !a.role) continue;
      const team = a.side === "blue" ? g.blueTeam : g.redTeam;
      out[team] ??= Object.fromEntries(ROLES.map((r) => [r, {}])) as Record<Role, Record<string, number>>;
      out[team][a.role][a.champion] = (out[team][a.role][a.champion] ?? 0) + 1;
    }
  }
  return out;
}

export function offEvidence(world: World, line: readonly [string, Role][]): string[] {
  return line
    .filter(([n, r]) => (world.played[US]?.[r]?.[n] ?? 0) < COMFORT_GAMES)
    .map(([n, r]) => `${US} has fewer than ${COMFORT_GAMES} games of ${n} in ${ROLE_LABEL[r].toLowerCase()}`);
}

function comfortPools(played: Record<string, Record<Role, Record<string, number>>>): Record<string, Record<Role, string[]>> {
  const out: Record<string, Record<Role, string[]>> = {};
  for (const [team, roles] of Object.entries(played)) {
    out[team] = Object.fromEntries(
      ROLES.map((r) => [r, Object.entries(roles[r]).filter(([n, k]) => k >= COMFORT_GAMES && playsRole(n, r) !== "off").sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).map(([n]) => n)]),
    ) as Record<Role, string[]>;
  }
  return out;
}

function gameFiveRate(games: readonly HistoryGame[]) {
  const bySeries = new Map<string, HistoryGame[]>();
  for (const g of games) if (g.bestOf === 5) bySeries.set(g.series, [...(bySeries.get(g.series) ?? []), g]);
  let reached = 0;
  let total = 0;
  for (const gs of bySeries.values()) {
    if (gs.length < 4) continue;
    total += 1;
    if (gs.length === 5) reached += 1;
  }
  const rate = total ? reached / total : 0;
  return { rate, band: bandText(rate), nBand: bucketCount(total) };
}

export function buildWorld(): World {
  const history = buildHistory();
  const played = playedCounts(history.games);
  return { history, policy: fitPolicy(history.games), pools: comfortPools(played), played, g5: gameFiveRate(history.games) };
}

export function openRoom(world: World, scenario: Scenario): Room {
  return { world, scenario, locks: locksBefore(scenario.prior, scenario.game.number), baseline: baselineCohort(world.history.games, scenario.game.us) };
}

export interface LinePlan {
  now: [string, Role][];
  later: { role: Role; prefer: string[] }[];
}

export interface Projection {
  actions: Action[];
  response: Candidate[];
  line: [string, Role][];
  fallbacks: string[];
  verdict: Verdict;
}

export function openRoles(actions: readonly Action[], side: Side): Role[] {
  return ROLES.filter((r) => !actions.some((a) => a.kind === "pick" && a.side === side && a.role === r));
}

export function banFor(room: Room, actions: Action[], side: Side): string {
  const target = other(side);
  const team = sideTeam(room.scenario, target);
  const legal = legalNow(actions, room.locks);
  let best: [string, number] | null = null;
  for (const role of openRoles(actions, target)) {
    for (const name of room.world.pools[team][role]) {
      if (!legal(name)) continue;
      const w = teamRate(room.world.policy, team, PATCH, name);
      if (!best || w > best[1] || (w === best[1] && name < best[0])) best = [name, w];
    }
  }
  if (best) return best[0];
  const fallback = CHAMPIONS.map((c) => c.name).filter(legal).sort((x, y) => teamRate(room.world.policy, team, PATCH, y) - teamRate(room.world.policy, team, PATCH, x) || x.localeCompare(y))[0];
  if (!fallback) throw new Error("No legal ban target");
  return fallback;
}

export function project(room: Room, plan: LinePlan): Projection {
  const { scenario: s, world, locks } = room;
  const actions: Action[] = s.game.actions.map((a) => ({ ...a }));
  const us = s.game.us;
  const fallbacks: string[] = [];
  const line: [string, Role][] = [];
  let response: Candidate[] | null = null;
  let later = 0;
  for (let i = actions.length; i < DRAFT_ORDER.length; i++) {
    const step = stepAt(i, s.game.firstPick);
    if (step.kind === "ban") {
      actions.push({ kind: "ban", side: step.side, champion: banFor(room, actions, step.side) });
      continue;
    }
    if (step.side !== us) {
      const ranked = predictPick(world.policy, { team: sideTeam(s, step.side), side: step.side, patch: PATCH, actions, legal: legalNow(actions, locks) });
      if (!response && line.length >= plan.now.length) response = ranked.slice(0, 5);
      actions.push({ kind: "pick", side: step.side, champion: ranked[0].champion, role: ranked[0].role });
      continue;
    }
    if (line.length < plan.now.length) {
      const [champion, role] = plan.now[line.length];
      actions.push({ kind: "pick", side: us, champion, role });
      line.push([champion, role]);
      continue;
    }
    const slot = plan.later[later++];
    if (!slot) throw new Error("The plan has fewer picks than the draft needs");
    const legal = legalNow(actions, locks);
    const played = world.played[US][slot.role];
    const anyFit = CHAMPIONS.filter((c) => playsRole(c.name, slot.role) !== "off").map((c) => c.name).sort((x, y) => (played[y] ?? 0) - (played[x] ?? 0) || x.localeCompare(y));
    const pool = [...new Set([...slot.prefer, ...world.pools[US][slot.role], ...anyFit])];
    const choice = pool.find(legal);
    if (!choice) throw new Error(`No legal ${slot.role} left for the plan`);
    if (choice !== slot.prefer[0]) {
      const gone = actions.find((a) => a.champion === slot.prefer[0]);
      fallbacks.push(`${slot.prefer[0]} gone (${!gone ? "locked" : gone.kind === "ban" ? "projected ban" : "taken"}) → ${choice}`);
    }
    actions.push({ kind: "pick", side: us, champion: choice, role: slot.role });
    line.push([choice, slot.role]);
  }
  return { actions, response: response ?? [], line, fallbacks, verdict: checkDraft(actions, s.game.firstPick, locks) };
}

export interface PoolCell {
  us: string[];
  them: string[];
}

export interface PoolColumn {
  game: number;
  current: boolean;
  conditional: boolean;
  cells: Record<Role, PoolCell>;
}

function greedyGame(world: World, locks: Set<string>): string[] {
  const taken: string[] = [];
  for (const role of ROLES) {
    for (const team of [US, THEM]) {
      const pick = world.pools[team][role].find((n) => !locks.has(n) && !taken.includes(n));
      if (pick) taken.push(pick);
    }
  }
  return taken;
}

export function pools(room: Room, completed: readonly Action[]): PoolColumn[] {
  const { world, scenario: s } = room;
  const cell = (locks: Set<string>, used: Set<string>) =>
    Object.fromEntries(
      ROLES.map((r) => [r, { us: world.pools[US][r].filter((n) => !locks.has(n) && !used.has(n)), them: world.pools[THEM][r].filter((n) => !locks.has(n) && !used.has(n)) }]),
    ) as Record<Role, PoolCell>;
  const columns: PoolColumn[] = [{ game: s.game.number, current: true, conditional: false, cells: cell(room.locks, new Set(s.game.actions.map((a) => a.champion))) }];
  const locks = new Set(room.locks);
  for (const a of completed) if (a.kind === "pick") locks.add(a.champion);
  futureGames(s).forEach((g, i) => {
    if (i > 0) for (const n of greedyGame(world, locks)) locks.add(n);
    columns.push({ game: g.number, current: false, conditional: g.conditional, cells: cell(new Set(locks), new Set()) });
  });
  return columns;
}

export interface BranchEval {
  branch: Branch;
  projection: Projection;
  macro: MacroCohort;
  supported: boolean;
  pools: PoolColumn[];
  refusals: string[];
}

export function evaluateBranch(room: Room, branch: Branch): BranchEval {
  const projection = project(room, { now: branch.now, later: branch.later });
  const macro = macroCohort(room.world.history.games, projection.actions, room.scenario.game.us);
  const evidence = offEvidence(room.world, projection.line);
  const supported = projection.verdict.legal && macro.floor.pass && evidence.length === 0;
  const refusals = [...projection.verdict.reasons, ...(macro.floor.pass ? [] : [`${macro.label}: ${macro.floor.reasons[0]}`]), ...evidence];
  return { branch, projection, macro, supported, pools: pools(room, projection.actions), refusals };
}

export function alternativeTo(evals: readonly BranchEval[], selected: BranchEval, locked: string | null): BranchEval {
  const others = evals.filter((e) => e.branch.id !== selected.branch.id);
  const alternative = others.find((e) => e.branch.id === locked) ?? others.find((e) => e.supported) ?? others[0];
  if (!alternative) throw new Error("A line needs another line to be compared against");
  return alternative;
}

export interface CostSide {
  eval: BranchEval;
  reply: Candidate[];
  usLeft: string[];
  usSpent: string[];
  themLeft: string[];
  themLost: string[];
  dragon: [number, number] | null;
}

export interface LineCost {
  game: number | null;
  conditional: boolean;
  selected: CostSide;
  alternative: CostSide;
}

export const REPLY_SHOWN = 3;

export const comfortLeft = (column: PoolColumn | undefined, team: "us" | "them") => (column ? [...new Set(ROLES.flatMap((r) => column.cells[r][team]))] : []);

export function lineCost(room: Room, selected: BranchEval, alternative: BranchEval): LineCost {
  const us = room.scenario.game.us;
  const nextOf = (e: BranchEval) => e.pools.find((c) => !c.current);
  const side = (e: BranchEval, against: BranchEval): CostSide => {
    const usLeft = comfortLeft(nextOf(e), "us");
    const themLeft = comfortLeft(nextOf(e), "them");
    return {
      eval: e,
      reply: e.projection.response.slice(0, REPLY_SHOWN),
      usLeft,
      usSpent: comfortLeft(nextOf(against), "us").filter((n) => !usLeft.includes(n)),
      themLeft,
      themLost: comfortLeft(nextOf(against), "them").filter((n) => !themLeft.includes(n)),
      dragon: e.supported && e.macro.bands ? e.macro.bands[us] : null,
    };
  };
  const next = nextOf(selected);
  return { game: next?.game ?? null, conditional: next?.conditional ?? false, selected: side(selected, alternative), alternative: side(alternative, selected) };
}

export const bandOf = ([lo, hi]: [number, number]) => `${lo}–${hi}%`;

export function replyBand(c: Candidate): string {
  const lo = Math.floor(c.p * 20) * 5;
  return `${lo}–${lo + 5}%`;
}

export const nextGameLabel = (cost: LineCost) => (cost.game === null ? "" : cost.conditional ? `Game ${cost.game}, if it happens` : `Game ${cost.game}`);

export function costSentences(cost: LineCost, us: string, them: string): string[] {
  const { selected: s, alternative: a } = cost;
  const other = a.eval.branch.letter;
  const today = s.dragon
    ? `Today · ${us} first dragon ${bandOf(s.dragon)} in similar simulated drafts${a.dragon ? `, against ${bandOf(a.dragon)} on ${other}` : ` · ${other} is not scored`}`
    : `Today · no first-dragon estimate · ${s.eval.refusals[0] ?? "off support"}`;
  if (cost.game === null) return [today];
  return [today, `${nextGameLabel(cost)} · ${us} keeps ${s.usLeft.length} comfort picks (${other}: ${a.usLeft.length}) · ${them} keeps ${s.themLeft.length} (${other}: ${a.themLeft.length})`];
}
