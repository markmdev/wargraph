import { BY_NAME, type Role } from "./champions.ts";

export type Side = "blue" | "red";
export type Kind = "ban" | "pick";

export interface Action {
  kind: Kind;
  side: Side;
  champion: string;
  role?: Role;
}

export interface GameRecord {
  number: number;
  firstPick: Side;
  actions: Action[];
  winner: Side | null;
  blueTeam: string;
  redTeam: string;
  remade?: boolean;
}

export interface Verdict {
  legal: boolean;
  reasons: string[];
}

const A = "A";
const B = "B";
export const DRAFT_ORDER: readonly { kind: Kind; actor: "A" | "B" }[] = [
  ...[A, B, A, B, A, B].map((actor) => ({ kind: "ban" as const, actor: actor as "A" | "B" })),
  ...[A, B, B, A, A, B].map((actor) => ({ kind: "pick" as const, actor: actor as "A" | "B" })),
  ...[B, A, B, A].map((actor) => ({ kind: "ban" as const, actor: actor as "A" | "B" })),
  ...[B, A, A, B].map((actor) => ({ kind: "pick" as const, actor: actor as "A" | "B" })),
];

export const other = (s: Side): Side => (s === "blue" ? "red" : "blue");

export function stepSide(index: number, firstPick: Side): Side {
  return DRAFT_ORDER[index].actor === "A" ? firstPick : other(firstPick);
}

export function stepAt(index: number, firstPick: Side): { kind: Kind; side: Side } {
  return { kind: DRAFT_ORDER[index].kind, side: stepSide(index, firstPick) };
}

export function picksOf(actions: readonly Action[], side?: Side): Action[] {
  return actions.filter((a) => a.kind === "pick" && (!side || a.side === side));
}

export function locksBefore(games: readonly GameRecord[], number: number): Set<string> {
  const locked = new Set<string>();
  for (const g of games) {
    if (g.remade || g.number >= number) continue;
    for (const a of picksOf(g.actions)) locked.add(a.champion);
  }
  return locked;
}

export function checkDraft(actions: readonly Action[], firstPick: Side, locked: ReadonlySet<string>): Verdict {
  const reasons: string[] = [];
  if (actions.length > DRAFT_ORDER.length) reasons.push(`Draft has ${actions.length} actions; the order allows 20`);
  const seen = new Set<string>();
  actions.forEach((a, i) => {
    if (i >= DRAFT_ORDER.length) return;
    const step = stepAt(i, firstPick);
    if (a.kind !== step.kind || a.side !== step.side) reasons.push(`Step ${i + 1} should be a ${step.side} ${step.kind}, got a ${a.side} ${a.kind}`);
    if (!BY_NAME.has(a.champion)) reasons.push(`Step ${i + 1}: unknown champion`);
    if (seen.has(a.champion)) reasons.push(`${a.champion} is already used in this game`);
    seen.add(a.champion);
    if (locked.has(a.champion)) reasons.push(`${a.champion} is Fearless-locked by an earlier pick in this series`);
  });
  return { legal: reasons.length === 0, reasons };
}

export function legalNow(actions: readonly Action[], locked: ReadonlySet<string>): (name: string) => boolean {
  const used = new Set(actions.map((a) => a.champion));
  return (name) => !locked.has(name) && !used.has(name);
}

export function winsOf(games: readonly GameRecord[]): Record<string, number> {
  const wins: Record<string, number> = {};
  for (const g of games) {
    if (g.remade || !g.winner) continue;
    const team = g.winner === "blue" ? g.blueTeam : g.redTeam;
    wins[team] = (wins[team] ?? 0) + 1;
  }
  return wins;
}

export function needed(bestOf: number): number {
  return Math.floor(bestOf / 2) + 1;
}

export function seriesOver(games: readonly GameRecord[], bestOf: number): boolean {
  return Object.values(winsOf(games)).some((w) => w >= needed(bestOf));
}

export function checkSeries(games: readonly GameRecord[], bestOf: number): Verdict {
  const reasons: string[] = [];
  const played: GameRecord[] = [];
  for (const g of [...games].sort((a, b) => a.number - b.number)) {
    if (seriesOver(played, bestOf)) {
      reasons.push(`Game ${g.number} is after the series was already decided`);
      continue;
    }
    const v = checkDraft(g.actions, g.firstPick, locksBefore(games, g.number));
    for (const r of v.reasons) reasons.push(`Game ${g.number}: ${r}`);
    played.push(g);
  }
  return { legal: reasons.length === 0, reasons };
}

export interface Selection {
  holder: string;
  firstPick: string;
  blue: string;
  exception: boolean;
}

export function resolveFirstSelection(
  holder: string,
  challenger: string,
  order: { team: string; take: "first" | "last" },
  side: { team: string; take: "blue" | "red" },
): Selection {
  const teams = new Set([holder, challenger]);
  if (!teams.has(order.team) || !teams.has(side.team)) throw new Error("First Selection names a team outside this game");
  const otherTeam = (t: string) => (t === holder ? challenger : holder);
  const firstPick = order.take === "first" ? order.team : otherTeam(order.team);
  const blue = side.take === "blue" ? side.team : otherTeam(side.team);
  return { holder, firstPick, blue, exception: order.team === side.team };
}

export function selectionHolder(games: readonly GameRecord[], number: number): string | null {
  const prev = games.filter((g) => !g.remade && g.number === number - 1)[0];
  if (!prev || !prev.winner) return null;
  return prev.winner === "blue" ? prev.redTeam : prev.blueTeam;
}
