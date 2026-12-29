import { z } from "zod";
import { ROLES, type Role } from "./champions.ts";
import { LEAGUE } from "./league.ts";
import {
  assertDraft,
  checkPicks,
  DRAFT_ORDER,
  locksBefore,
  other,
  picksOf,
  seriesOver,
  stepAt,
  winsOf,
  type Action,
  type Side,
} from "./fearless.ts";

const champion = z.string().refine((c) => LEAGUE.byName.has(c));
const names = z
  .array(champion)
  .max(LEAGUE.champions.length)
  .refine((a) => new Set(a).size === a.length);
const side = z.enum(["red", "blue"]);
const seat = z.union([z.literal(0), z.literal(1)]);
const role = z.enum(ROLES);
const label = z.string().trim().min(1).max(48);
const player = z.object({ name: z.string().max(48), regulars: names, added: names, removed: names });
export const teamSchema = z.object({ name: label, players: z.array(player).length(5) });
const actions = z
  .array(z.object({ kind: z.enum(["ban", "pick"]), side, champion, role: role.optional() }))
  .max(DRAFT_ORDER.length);
const game = z.object({
  number: z.int().min(1).max(5),
  blueTeam: z.enum(["0", "1"]),
  redTeam: z.enum(["0", "1"]),
  firstPick: side,
  selection: seat.nullable(),
  choice: z.enum(["side", "order"]),
  actions,
  winner: side.nullable(),
  picksOnly: z.literal(true).optional(),
  drafts: z.array(actions).max(6),
});
const keep = z.object({ champion, role, game: z.int().min(1).max(5) });
const schema = z.object({
  title: z.string().max(60),
  teams: z.array(teamSchema).length(2),
  best: z.union([z.literal(3), z.literal(5)]),
  games: z.array(game).min(1).max(5),
  keeps: z.array(keep).max(25),
  notes: z.array(z.string().max(160)).max(5),
  before: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
export type Series = z.infer<typeof schema>;
export type Team = z.infer<typeof teamSchema>;
export type Player = z.infer<typeof player>;
export type Game = z.infer<typeof game>;
export type Keep = z.infer<typeof keep>;
export type Change = (s: Series) => void;
export type Edit = (change: Change) => void;
export type View = "Plan" | "Draft" | "Match brief" | "Opponents" | "My team";
export const blankPlayer = (name = ""): Player => ({ name, regulars: [], added: [], removed: [] });
export const newGame = (number = 1, blueTeam: Game["blueTeam"] = "0", firstPick: Side = "blue"): Game => ({
  number,
  blueTeam,
  redTeam: blueTeam === "0" ? "1" : "0",
  firstPick,
  selection: null,
  choice: "order",
  actions: [],
  winner: null,
  drafts: [],
});
export const newSeries = (a: Team, b: Team, best: 3 | 5): Series => ({
  title: "",
  teams: [a, b],
  best,
  games: [newGame()],
  notes: Array(best).fill(""),
  keeps: [],
});
export const current = (s: Series) => s.games[s.games.length - 1];
export const done = (s: Series) => seriesOver(s.games, s.best);
export function score(s: Series) {
  const w = winsOf(s.games);
  return [w[0] ?? 0, w[1] ?? 0];
}
export const seatOf = (g: Game, side: Side) => Number(side === "blue" ? g.blueTeam : g.redTeam);
export const sideOf = (g: Game, t: number) => (Number(g.blueTeam) === t ? "blue" : "red");
export const turn = (g: Game) =>
  g.actions.length < DRAFT_ORDER.length && !g.winner ? stepAt(g.actions.length, g.firstPick) : null;
export const regulars = (p: Player) =>
  [...new Set([...p.regulars, ...p.added])].filter((c) => !p.removed.includes(c));
export function remaining(s: Series, excluded: Set<string>) {
  return s.teams.map((t) =>
    t.players.map((p) => {
      const pool = regulars(p);
      return pool.length ? pool.filter((c) => !excluded.has(c)) : null;
    }),
  );
}
export const counts = (s: Series, excluded: Set<string>) =>
  remaining(s, excluded).map((team) => team.map((p) => p?.length ?? null));
export function excludedFor(s: Series, g = current(s), includeBans = true) {
  const blocked = locksBefore(s.games, g.number);
  for (const a of g.actions) if (includeBans || a.kind === "pick") blocked.add(a.champion);
  return blocked;
}
export function available(g: Game, side: Side) {
  const assigned = picksOf(g.actions, side).map((a) => a.role);
  return ROLES.filter((r) => !assigned.includes(r));
}
export function play(s: Series, name: string, role?: Role) {
  const g = current(s),
    step = turn(g);
  if (!step) throw Error("Draft finished");
  const a: Action = { ...step, champion: name };
  if (step.kind === "pick") {
    const free = available(g, step.side);
    const match = LEAGUE.byName.get(name);
    a.role =
      role ??
      free.find((r) => regulars(s.teams[seatOf(g, step.side)].players[ROLES.indexOf(r)]).includes(name)) ??
      free.find((r) => match?.role === r || match?.flex.includes(r)) ??
      free[0];
  }
  const next = [...g.actions, a];
  assertDraft(next, g.firstPick, locksBefore(s.games, g.number), LEAGUE);
  g.actions = next;
}
export function finish(s: Series, winner: Side) {
  const g = current(s);
  if (g.winner || g.actions.length !== (g.picksOnly ? 10 : DRAFT_ORDER.length))
    throw Error("Finish the draft first");
  validateGame(s, g);
  g.winner = winner;
  if (!done(s)) {
    const next = newGame(g.number + 1);
    next.selection = seatOf(g, other(winner)) === 0 ? 0 : 1;
    s.games.push(next);
  }
}
export function reopen(s: Series, index: number) {
  const g = s.games[index];
  if (!g?.winner) throw Error("Game is still open");
  s.games.length = index + 1;
  g.winner = null;
  if (g.picksOnly) {
    delete g.picksOnly;
    g.actions = [];
  }
}
export function addEarlier(s: Series, picks: string[][], winner: number, blue = 0) {
  const g = current(s);
  if (g.winner || g.actions.length) throw Error("The series has already started or ended");
  if (picks.length !== 2 || picks.some((row) => row.length !== 5))
    throw Error("Enter five picks for each team in Game " + g.number);
  const record = newGame(g.number, blue === 0 ? "0" : "1");
  record.picksOnly = true;
  record.actions = picks.flatMap((row, t) =>
    row.map((champion, i) => ({ kind: "pick" as const, side: sideOf(record, t), champion, role: ROLES[i] })),
  );
  validateGame(s, record);
  s.games[s.games.length - 1] = record;
  finish(s, sideOf(record, winner));
}
export function setKeep(s: Series, value: Keep) {
  if (value.game > s.best || value.game < current(s).number || done(s)) throw Error("Game unavailable");
  if (excludedFor(s, current(s), value.game === current(s).number).has(value.champion))
    throw Error(value.champion + " is unavailable");
  const duplicate = s.keeps.find((k) => k.champion === value.champion);
  if (duplicate && !s.games[duplicate.game - 1]?.winner)
    throw Error(value.champion + " is already planned for Game " + duplicate.game);
  s.keeps = s.keeps.filter((k) => k !== duplicate && (k.game !== value.game || k.role !== value.role));
  s.keeps.push(value);
}
export function conflicts(s: Series, k: Keep) {
  for (const g of s.games) {
    if (g.number > k.game) break;
    const a = g.actions.find((a) => a.champion === k.champion && (a.kind === "pick" || g.number === k.game));
    if (a && (g.number < k.game || seatOf(g, a.side) === 1 || a.kind === "ban"))
      return { team: s.teams[seatOf(g, a.side)].name, game: g.number, kind: a.kind };
  }
}
function validateGame(s: Series, g: Game) {
  const used = locksBefore(s.games, g.number);
  if (g.blueTeam === g.redTeam) throw Error("Check sides");
  if (g.picksOnly) {
    const check = checkPicks(g.actions, used, LEAGUE);
    if (g.actions.length !== 10 || g.actions.some((a) => !a.role) || !check.legal)
      throw Error(check.reasons[0] || "Invalid picks");
  } else assertDraft(g.actions, g.firstPick, used, LEAGUE);
  for (const d of g.drafts) assertDraft(d, g.firstPick, used, LEAGUE);
}
export function parseSeries(input: unknown): Series {
  const s = schema.parse(input);
  if (s.notes.length !== s.best || s.teams[0].name === s.teams[1].name) throw Error("Check series");
  s.games.forEach((g, i) => {
    if (g.number !== i + 1 || seriesOver(s.games.slice(0, i), s.best)) throw Error("Check game order");
    validateGame(s, g);
    if (g.winner ? g.actions.length !== (g.picksOnly ? 10 : DRAFT_ORDER.length) : g.picksOnly || g !== current(s))
      throw Error("Incomplete game");
  });
  if (done(s) !== Boolean(current(s).winner)) throw Error("Missing game");
  const slots = new Set(s.keeps.map((k) => k.game + k.role));
  if (
    slots.size !== s.keeps.length ||
    new Set(s.keeps.map((k) => k.champion)).size !== slots.size ||
    s.keeps.some((k) => k.game > s.best)
  )
    throw Error("Check plan");
  return s;
}

export type Loss = { role: Role; left: number };
export function options(s: Series) {
  const g = current(s),
    unavailable = excludedFor(s, g);
  const pools = remaining(s, excludedFor(s, g, turn(g)?.kind === "ban" || g.number === s.best));
  return LEAGUE.champions
    .filter((c) => !unavailable.has(c.name))
    .map((c) => {
      const losses = pools.map((team) =>
        team.flatMap((pool, i) => (pool?.includes(c.name) ? [{ role: ROLES[i], left: pool.length }] : [])),
      );
      const cost = losses.map((side) => side.reduce((n, x) => n + 1 / x.left, 0));
      return { ...c, losses, cost };
    })
    .sort((a, b) => b.cost[1] - a.cost[1] || a.cost[0] - b.cost[0] || a.name.localeCompare(b.name));
}
