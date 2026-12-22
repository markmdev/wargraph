import { CHAMPIONS, ROLES, ROLE_LABEL, playsRole, type Role } from "./champions.ts";
import { bandText, bucketCount } from "./cohort.ts";
import { assertDraft, DRAFT_ORDER, legalNow, locksBefore, other, picksOf, stepAt, type Action, type Side } from "./fearless.ts";
import { buildHistory, type History, type HistoryGame } from "./history.ts";
import { baselineCohort, macroCohort, thinCohortCause, type MacroCohort } from "./macro.ts";
import { fitPolicy, openRoles, predictPick, teamRate, type Candidate, type Policy } from "./policy.ts";
import { futureGames, PATCH, seriesTeamName, sideTeam, type CurrentGame, type PinnedLine, type SeriesState } from "./scenario.ts";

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
  series: SeriesState;
  game: CurrentGame;
  us: Side;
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

export function openRoom(world: World, series: SeriesState): Room {
  const game = series.game ?? series.finishedGames[series.finishedGames.length - 1];
  const us = game.blueTeam === series.teamA ? "blue" : "red";
  return { world, series, game, us, locks: locksBefore(series.finishedGames, game.number), baseline: baselineCohort(world.history.games, us) };
}

export type Answer = Omit<Candidate, "p"> & { p: number | null };

export interface Projection {
  actions: Action[];
  response: Answer[];
  responseStep: number | null;
  line: [string, Role][];
}

export function banFor(room: Room, actions: Action[], side: Side): string {
  const target = other(side);
  const team = sideTeam(room.game, target).id;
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

export function project(room: Room, line?: PinnedLine): Projection {
  const { world, game, us, locks } = room;
  const actions = [...(line?.actions ?? game.actions)];
  assertDraft(actions, game.firstPick, locks);
  let response: Answer[] = [];
  let responseStep: number | null = null;
  while (actions.length < DRAFT_ORDER.length) {
    const step = stepAt(actions.length, game.firstPick);
    if (step.kind === "ban") {
      actions.push({ ...step, champion: banFor(room, actions, step.side) });
      continue;
    }
    const team = sideTeam(game, step.side).id;
    const ranked = predictPick(world.policy, { team, side: step.side, patch: PATCH, actions, legal: legalNow(actions, locks) });
    const supported = (c: Candidate) => world.pools[team][c.role].includes(c.champion);
    if (step.side !== us && responseStep === null) {
      responseStep = actions.length;
      response = ranked.slice(0, 5).map((c) => ({ ...c, p: supported(c) ? c.p : null }));
    }
    const { champion, role } = ranked.find(supported) ?? ranked[0];
    actions.push({ ...step, champion, role });
  }
  return { actions, response, responseStep, line: picksOf(actions, us).map((a) => [a.champion, a.role!]) };
}

export interface PoolCell {
  us: string[];
  them: string[];
}

export interface PoolColumn {
  game: number;
  conditional: boolean;
  cells: Record<Role, PoolCell>;
}

export interface Pools {
  now: PoolColumn;
  next: PoolColumn | null;
}

function pools(room: Room, prefix: readonly Action[], completed: readonly Action[]): Pools {
  const { world, series: s, game } = room;
  const column = (game: number, conditional: boolean, gone: Set<string>): PoolColumn => ({
    game,
    conditional,
    cells: Object.fromEntries(ROLES.map((r) => [r, { us: world.pools[s.teamA][r].filter((n) => !gone.has(n)), them: world.pools[s.teamB][r].filter((n) => !gone.has(n)) }])) as Record<Role, PoolCell>,
  });
  const next = futureGames(s)[0];
  return {
    now: column(game.number, false, new Set([...room.locks, ...prefix.map((a) => a.champion)])),
    next: next ? column(next.number, next.conditional, new Set([...room.locks, ...picksOf(completed).map((a) => a.champion)])) : null,
  };
}

export interface LineEval {
  letter: string | null;
  actions: readonly Action[];
  projection: Projection;
  macro: MacroCohort;
  supported: boolean;
  pools: Pools;
  refusals: string[];
}

export function evaluateLine(room: Room, line?: PinnedLine): LineEval {
  const { world, game, us } = room;
  const actions = line?.actions ?? game.actions;
  const projection = project(room, line);
  const cohort = macroCohort(world.history.games, projection.actions, us);
  const refusals = cohort.floor.pass ? [] : [thinCohortCause(cohort.key)];
  for (const a of picksOf(projection.actions)) {
    const team = sideTeam(game, a.side);
    const role = a.role!;
    if ((world.played[team.id][role][a.champion] ?? 0) < COMFORT_GAMES) {
      refusals.push(`${seriesTeamName(room.series, team.id)} has fewer than ${COMFORT_GAMES} games of ${a.champion} in ${ROLE_LABEL[role].toLowerCase()}`);
    }
  }
  const supported = refusals.length === 0;
  const macro = supported ? cohort : { ...cohort, rates: null, bands: null, gold: null };
  return { letter: line?.letter ?? null, actions, projection, macro, supported, pools: pools(room, actions, projection.actions), refusals };
}

export const lineLabel = (line: LineEval) => line.letter ? `Line ${line.letter}` : "Current draft";

export interface CostSide {
  eval: LineEval;
  reply: Answer[];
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
  delta: {
    usLeft: number | null;
    themLeft: number | null;
    firstDragonPP: number | null;
    gold14: number | null;
  };
}

export const comfortLeft = (column: PoolColumn | null, team: "us" | "them") => (column ? [...new Set(ROLES.flatMap((r) => column.cells[r][team]))] : []);

export function lineCost(room: Room, selected: LineEval, alternative: LineEval): LineCost {
  const us = room.us;
  const side = (e: LineEval, against: LineEval): CostSide => {
    const usLeft = comfortLeft(e.pools.next, "us");
    const themLeft = comfortLeft(e.pools.next, "them");
    return {
      eval: e,
      reply: e.projection.response,
      usLeft,
      usSpent: comfortLeft(against.pools.next, "us").filter((n) => !usLeft.includes(n)),
      themLeft,
      themLost: comfortLeft(against.pools.next, "them").filter((n) => !themLeft.includes(n)),
      dragon: e.supported && e.macro.bands ? e.macro.bands[us] : null,
    };
  };
  const next = selected.pools.next;
  const a = side(selected, alternative);
  const b = side(alternative, selected);
  return {
    game: next?.game ?? null,
    conditional: next?.conditional ?? false,
    selected: a,
    alternative: b,
    delta: {
      usLeft: next ? a.usLeft.length - b.usLeft.length : null,
      themLeft: next ? a.themLeft.length - b.themLeft.length : null,
      firstDragonPP: selected.macro.rates && alternative.macro.rates ? 100 * (selected.macro.rates[us] - alternative.macro.rates[us]) : null,
      gold14: selected.macro.gold && alternative.macro.gold ? selected.macro.gold.median[14] - alternative.macro.gold.median[14] : null,
    },
  };
}

export const bandOf = ([lo, hi]: [number, number]) => `${lo}–${hi}%`;

export function replyBand(c: Answer): string {
  return c.p === null ? "Needs a scrim" : bandText(c.p);
}

export const gameLabel = (game: number, conditional: boolean) => (conditional ? `Game ${game}, if it happens` : `Game ${game}`);

export const lineText = (line: readonly [string, Role][]) => line.map(([n]) => n).join(" · ");
