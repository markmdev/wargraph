import { playsRole, ROLE_LABEL, champ } from "./champions.ts";
import { bucketCount, band, floorCheck, type FloorCheck, type Unit } from "./cohort.ts";
import type { Action, Side } from "./fearless.ts";
import { bottomTempo, GOLD_MINUTES, type Dragon, type HistoryGame } from "./history.ts";

export const DRAGON_CLASSES: readonly Dragon[] = ["blue", "red", "neither"];
export const EDGES = [-1.0, -0.35, 0.35, 1.0] as const;
export const BIN_LABEL = ["Far behind on bot-side tempo", "Behind on bot-side tempo", "Even bot-side tempo", "Ahead on bot-side tempo", "Far ahead on bot-side tempo"];

export type CohortKey = { kind: "tempo"; bin: number } | { kind: "flex"; from: string; to: string };

export function cohortKey(actions: readonly Action[], side: Side): CohortKey {
  for (const a of actions) {
    if (a.kind !== "pick" || a.side !== side || !a.role) continue;
    if (playsRole(a.champion, a.role) === "off") return { kind: "flex", from: champ(a.champion).role, to: a.role };
  }
  const other: Side = side === "red" ? "blue" : "red";
  const d = bottomTempo(actions, side) - bottomTempo(actions, other);
  return { kind: "tempo", bin: EDGES.filter((e) => d > e).length };
}

export function keyLabel(k: CohortKey): string {
  return k.kind === "tempo" ? BIN_LABEL[k.bin] : `${ROLE_LABEL[k.from as keyof typeof ROLE_LABEL]} champion played in ${ROLE_LABEL[k.to as keyof typeof ROLE_LABEL].toLowerCase()}`;
}

export function thinCohortCause(k: CohortKey): string {
  const games = "Not enough matching synthetic games";
  if (k.kind === "tempo") return `${games} for this draft shape`;
  return `${games} with a ${ROLE_LABEL[k.from as keyof typeof ROLE_LABEL].toLowerCase()} champion played in ${ROLE_LABEL[k.to as keyof typeof ROLE_LABEL].toLowerCase()}`;
}

const same = (a: CohortKey, b: CohortKey) => (a.kind === "tempo" && b.kind === "tempo" ? a.bin === b.bin : a.kind === "flex" && b.kind === "flex" && a.from === b.from && a.to === b.to);

export const GOLD_STEP = 50;

export interface GoldCurve {
  median: number[];
  lo: number[];
  hi: number[];
}

function quantile(sorted: readonly number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const i = Math.floor(pos);
  return sorted[i] + (sorted[Math.min(i + 1, sorted.length - 1)] - sorted[i]) * (pos - i);
}

const toStep = (g: number) => Math.round(g / GOLD_STEP) * GOLD_STEP;

export function goldCurve(games: readonly HistoryGame[], side: Side): GoldCurve {
  const sign = side === "blue" ? 1 : -1;
  const curve: GoldCurve = { median: [], lo: [], hi: [] };
  for (let m = 0; m <= GOLD_MINUTES; m++) {
    const xs = games.map((g) => sign * g.gold[m]).sort((a, b) => a - b);
    curve.median.push(toStep(quantile(xs, 0.5)));
    curve.lo.push(toStep(quantile(xs, 0.25)));
    curve.hi.push(toStep(quantile(xs, 0.75)));
  }
  return curve;
}

export function goldText(g: number): string {
  if (g === 0) return "±0";
  return `${g > 0 ? "+" : "−"}${(Math.abs(g) / 1000).toFixed(2).replace(/0$/, "")}k`;
}

export interface MacroCohort {
  key: CohortKey;
  label: string;
  n: number;
  nBand: string;
  floor: FloorCheck;
  rates: Record<Dragon, number> | null;
  bands: Record<Dragon, [number, number]> | null;
  gold: GoldCurve | null;
}

function unitsOf(games: readonly HistoryGame[], side: Side): Unit[] {
  return games.map((g) => ({ key: `${g.series}/${g.number}`, series: g.series, opponent: side === "red" ? g.blueTeam : g.redTeam, outcome: g.dragon }));
}

function summarise(key: CohortKey, label: string, games: readonly HistoryGame[], side: Side): MacroCohort {
  const units = unitsOf(games, side);
  const floor = floorCheck(units, DRAGON_CLASSES);
  const n = units.length;
  const rates = floor.pass ? (Object.fromEntries(DRAGON_CLASSES.map((c) => [c, units.filter((u) => u.outcome === c).length / n])) as Record<Dragon, number>) : null;
  const bands = rates ? (Object.fromEntries(DRAGON_CLASSES.map((c) => [c, band(rates[c])])) as Record<Dragon, [number, number]>) : null;
  const gold = floor.pass ? goldCurve(games, side) : null;
  return { key, label, n, nBand: bucketCount(n), floor, rates, bands, gold };
}

export function macroCohort(history: readonly HistoryGame[], actions: readonly Action[], side: Side): MacroCohort {
  const key = cohortKey(actions, side);
  const games = history.filter((g) => same(cohortKey(g.actions, side), key));
  return summarise(key, keyLabel(key), games, side);
}

export function baselineCohort(history: readonly HistoryGame[], side: Side): MacroCohort {
  return summarise({ kind: "tempo", bin: -1 }, `All ${side}-side games`, history, side);
}
