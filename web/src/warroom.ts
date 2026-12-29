import { CHAMPIONS, EXAMPLE, ROLES, ROLE_LABEL, playsRole, type Role } from "./champions.ts";
import { bandText, bucketCount } from "./cohort.ts";
import { assertDraft, DRAFT_ORDER, legalNow, locksBefore, other, picksOf, stepAt, type Action, type Side } from "./fearless.ts";
import { buildHistory, type History, type HistoryGame } from "./history.ts";
import { baselineCohort, macroCohort, thinCohortCause, type MacroCohort } from "./macro.ts";
import { fitPolicy, openRoles, predictPick, teamRate, type Candidate, type Policy } from "./policy.ts";
import { futureGames, PATCH, score, seriesTeamName, sideTeam, type CurrentGame, type FinishedGame, type PinnedLine, type RolePools, type SeriesState } from "./scenario.ts";

export const COMFORT_GAMES = 10;
export const COMFORT_MEANING = "Comfort picks are the champions in each player's pool.";
export const comfortMeaning = (room: Room) => room.record
  ? `Comfort picks have at least ${COMFORT_GAMES} games in the role.`
  : COMFORT_MEANING;

export interface World {
  history: History;
  policy: Policy;
  pools: Record<string, Record<Role, string[]>>;
  played: Record<string, Record<Role, Record<string, number>>>;
  g5: { rate: number; band: string; nBand: string };
}

export interface MatchRecord {
  world: World;
  baseline: MacroCohort;
}

export interface Room {
  record: MatchRecord | null;
  series: SeriesState;
  game: CurrentGame;
  us: Side;
  locks: Set<string>;
  pools: Record<"us" | "them", RolePools>;
  tally: [number, number];
  picksOnly: boolean;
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

export function openRoom(world: World, series: SeriesState, result?: FinishedGame): Room {
  const game = series.game ?? series.finishedGames[series.finishedGames.length - 1];
  const us = game.blueTeam === series.teamA ? "blue" : "red";
  return {
    record: series.pools ? null : { world, baseline: baselineCohort(world.history.games, us) },
    series,
    game,
    us,
    locks: locksBefore(series.finishedGames, game.number),
    pools: series.pools ? { us: series.pools.teamA, them: series.pools.teamB } : { us: world.pools[series.teamA], them: world.pools[series.teamB] },
    tally: score(result ? { ...series, finishedGames: [...series.finishedGames, result] } : series),
    picksOnly: result?.picksOnly ?? false,
  };
}

export type Answer = Omit<Candidate, "p"> & { p: number | null; games: number };

export interface Projection {
  actions: Action[];
  response: Answer[];
  responseStep: number | null;
  line: [string, Role][];
}

function banFor(world: World, room: Room, actions: Action[], side: Side): string {
  const target = other(side);
  const team = sideTeam(room.game, target).id;
  const legal = legalNow(actions, room.locks, EXAMPLE);
  let best: [string, number] | null = null;
  for (const role of openRoles(actions, target)) {
    for (const name of world.pools[team][role]) {
      if (!legal(name)) continue;
      const w = teamRate(world.policy, team, PATCH, name);
      if (!best || w > best[1] || (w === best[1] && name < best[0])) best = [name, w];
    }
  }
  if (best) return best[0];
  const fallback = CHAMPIONS.map((c) => c.name).filter(legal).sort((x, y) => teamRate(world.policy, team, PATCH, y) - teamRate(world.policy, team, PATCH, x) || x.localeCompare(y))[0];
  if (!fallback) throw new Error("No legal ban target");
  return fallback;
}

export function project(room: Room, line?: PinnedLine): Projection {
  const { record, game, us, locks } = room;
  const actions = [...(line?.actions ?? game.actions)];
  const ours = () => picksOf(actions, us).map((a): [string, Role] => [a.champion, a.role!]);
  if (!record) return { actions, response: [], responseStep: null, line: ours() };
  const { world } = record;
  assertDraft(actions, game.firstPick, locks, EXAMPLE);
  let response: Answer[] = [];
  let responseStep: number | null = null;
  while (actions.length < DRAFT_ORDER.length) {
    const step = stepAt(actions.length, game.firstPick);
    if (step.kind === "ban") {
      actions.push({ ...step, champion: banFor(world, room, actions, step.side) });
      continue;
    }
    const team = sideTeam(game, step.side).id;
    const ranked = predictPick(world.policy, { team, side: step.side, patch: PATCH, actions, legal: legalNow(actions, locks, EXAMPLE) });
    const supported = (c: Candidate) => world.pools[team][c.role].includes(c.champion);
    if (step.side !== us && responseStep === null) {
      responseStep = actions.length;
      response = ranked.slice(0, 5).map((c) => ({ ...c, p: supported(c) ? c.p : null, games: gamesIn(world, team, c.role, c.champion) }));
    }
    const { champion, role } = ranked.find(supported) ?? ranked[0];
    actions.push({ ...step, champion, role });
  }
  return { actions, response, responseStep, line: ours() };
}

export interface PoolCell {
  us: string[];
  them: string[];
}

export interface PoolColumn {
  basis: "so far" | "projected" | "final";
  game: number;
  conditional: boolean;
  cells: Record<Role, PoolCell>;
}

export interface Pools {
  now: PoolColumn;
  next: PoolColumn | null;
}

export function pools(room: Room, prefix: readonly Action[], completed: readonly Action[]): Pools {
  const { series: s, game } = room;
  const column = (game: number, conditional: boolean, gone: Set<string>): PoolColumn => ({
    basis: room.picksOnly || prefix.length === DRAFT_ORDER.length ? "final" : completed.length > prefix.length ? "projected" : "so far",
    game,
    conditional,
    cells: Object.fromEntries(ROLES.map((r) => [r, { us: room.pools.us[r].filter((n) => !gone.has(n)), them: room.pools.them[r].filter((n) => !gone.has(n)) }])) as Record<Role, PoolCell>,
  });
  const next = futureGames(s)[0];
  return {
    now: column(game.number, false, new Set([...room.locks, ...prefix.map((a) => a.champion)])),
    next: next ? column(next.number, next.conditional, new Set([...room.locks, ...picksOf(completed).map((a) => a.champion)])) : null,
  };
}

export const leftLabel = ({ basis }: PoolColumn) => basis === "final" ? "left" : basis === "projected" ? "projected" : "left so far";

export interface LineEval {
  letter: string | null;
  actions: readonly Action[];
  projection: Projection;
  macro: MacroCohort | null;
  supported: boolean;
  pools: Pools;
  refusals: string[];
}

const gamesIn = (world: World, team: string, role: Role, name: string) => world.played[team][role][name] ?? 0;

const gamesText = (games: number) => (games === 0 ? "No games" : games === 1 ? "Only 1 game" : `Only ${games} games`);

function thinPick({ world }: MatchRecord, room: Room, a: Action): string | null {
  const team = sideTeam(room.game, a.side).id;
  const games = gamesIn(world, team, a.role!, a.champion);
  if (games >= COMFORT_GAMES) return null;
  const whose = a.side === room.us ? "" : `${seriesTeamName(room.series, team)} `;
  const elsewhere = ROLES.some((role) => role !== a.role && gamesIn(world, team, role, a.champion) > 0);
  const where = playsRole(a.champion, a.role!) === "primary" && !elsewhere ? "" : ` in ${ROLE_LABEL[a.role!].toLowerCase()}`;
  return `${gamesText(games).replace(/games?$/, (word) => whose + word)} on ${a.champion}${where}`;
}

export function evaluateLine(room: Room, line?: PinnedLine): LineEval {
  const { record, game, us } = room;
  const actions = line?.actions ?? game.actions;
  const projection = project(room, line);
  const shared = { letter: line?.letter ?? null, actions, projection, pools: pools(room, actions, projection.actions) };
  if (!record) return { ...shared, macro: null, supported: true, refusals: [] };
  const cohort = macroCohort(record.world.history.games, projection.actions, us);
  const thin = picksOf(projection.actions).sort((a, b) => Number(b.side === us) - Number(a.side === us)).flatMap((a) => thinPick(record, room, a) ?? []);
  const refusals = [...thin, ...(cohort.floor.pass ? [] : [thinCohortCause(cohort.key)])];
  const supported = refusals.length === 0;
  const macro = supported ? cohort : { ...cohort, rates: null, bands: null, gold: null };
  return { ...shared, macro, supported, refusals };
}

export function offComfort(room: Room, pick: Action): string | null {
  const team = pick.side === room.us ? "us" : "them";
  const pool = room.pools[team][pick.role!];
  if (pool.includes(pick.champion)) return null;
  if (!room.record) return pool.length ? "Not in pool" : null;
  return gamesText(gamesIn(room.record.world, sideTeam(room.game, pick.side).id, pick.role!, pick.champion));
}

export interface Today {
  comfort: number;
  picks: number;
}

export function comfortToday(room: Room, line: LineEval, team: "us" | "them"): Today {
  const picks = picksOf(line.projection.actions, team === "us" ? room.us : other(room.us)).filter((a) => room.pools[team][a.role!].length > 0);
  return { comfort: picks.filter((a) => offComfort(room, a) === null).length, picks: picks.length };
}

export const isEntered = (room: Room, team: "us" | "them", role: Role) => room.record !== null || room.pools[team][role].length > 0;

export const hasPool = (room: Room, team: "us" | "them") => ROLES.some((role) => isEntered(room, team, role));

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

export function stepGap(line: LineEval, reference: LineEval): string {
  const gap = line.actions.length - reference.actions.length;
  const n = Math.abs(gap);
  return gap ? `${n} step${n === 1 ? "" : "s"} ${gap < 0 ? "behind" : "ahead"}` : "";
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

export const knownLeft = (room: Room, column: PoolColumn, team: "us" | "them") => (hasPool(room, team) ? comfortLeft(column, team).length : null);

export function lineCost(room: Room, selected: LineEval, alternative: LineEval): LineCost {
  const us = room.us;
  const comparable = selected.actions.length === alternative.actions.length;
  const side = (e: LineEval, against: LineEval): CostSide => {
    const usLeft = comfortLeft(e.pools.next, "us");
    const themLeft = comfortLeft(e.pools.next, "them");
    return {
      eval: e,
      reply: e.projection.response,
      usLeft,
      usSpent: comparable ? comfortLeft(against.pools.next, "us").filter((n) => !usLeft.includes(n)) : [],
      themLeft,
      themLost: comparable ? comfortLeft(against.pools.next, "them").filter((n) => !themLeft.includes(n)) : [],
      dragon: e.macro?.bands ? e.macro.bands[us] : null,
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
      usLeft: comparable && next ? a.usLeft.length - b.usLeft.length : null,
      themLeft: comparable && next ? a.themLeft.length - b.themLeft.length : null,
      firstDragonPP: comparable && selected.macro?.rates && alternative.macro?.rates ? 100 * (selected.macro.rates[us] - alternative.macro.rates[us]) : null,
      gold14: comparable && selected.macro?.gold && alternative.macro?.gold ? selected.macro.gold.median[14] - alternative.macro.gold.median[14] : null,
    },
  };
}

export const bandOf = ([lo, hi]: [number, number]) => `${lo}–${hi}%`;

export function replyBand(c: Answer): string {
  return c.p === null ? gamesText(c.games) : bandText(c.p);
}

export const gameLabel = (game: number, conditional: boolean) => (conditional ? `Game ${game}, if it happens` : `Game ${game}`);

export const lineText = (line: readonly [string, Role][]) => line.map(([n]) => n).join(" · ");
