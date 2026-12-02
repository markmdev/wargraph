import { CHAMPIONS, ROLES, champ, playsRole, type Role } from "./champions.ts";
import type { Action, Side } from "./fearless.ts";
import { ROLE_FIT, type HistoryGame } from "./history.ts";

type Cond = "enemy_early_jng" | "enemy_early_bot" | "enemy_scaling2" | "enemy_engage2";

export function conditions(enemy: readonly Action[]): Cond[] {
  const foes = enemy.filter((a) => a.kind === "pick").map((a) => ({ c: champ(a.champion), role: a.role }));
  const out: Cond[] = [];
  if (foes.some((x) => x.role === "JNG" && x.c.tempo >= 0.5)) out.push("enemy_early_jng");
  if (foes.some((x) => (x.role === "BOT" || x.role === "SUP") && x.c.tempo >= 0.3)) out.push("enemy_early_bot");
  if (foes.filter((x) => x.c.tags.includes("scaling")).length >= 2) out.push("enemy_scaling2");
  if (foes.filter((x) => x.c.tags.includes("engage")).length >= 2) out.push("enemy_engage2");
  return out;
}

export interface Policy {
  team: Record<string, Record<string, number>>;
  teamTotal: Record<string, number>;
  patch: Record<string, Record<string, number>>;
  patchTotal: Record<string, number>;
  league: Record<string, number>;
  leagueTotal: number;
  cond: Record<Cond, Record<string, number>>;
  condTotal: Record<Cond, number>;
}

export interface Candidate {
  champion: string;
  role: Role;
  p: number;
}

const K_TEAM = 12;
const K_PATCH = 40;
const K_COND = 30;

export function fitPolicy(games: readonly HistoryGame[]): Policy {
  const pol: Policy = { team: {}, teamTotal: {}, patch: {}, patchTotal: {}, league: {}, leagueTotal: 0, cond: { enemy_early_jng: {}, enemy_early_bot: {}, enemy_scaling2: {}, enemy_engage2: {} }, condTotal: { enemy_early_jng: 0, enemy_early_bot: 0, enemy_scaling2: 0, enemy_engage2: 0 } };
  const bump = (m: Record<string, number>, k: string) => (m[k] = (m[k] ?? 0) + 1);
  for (const g of games) {
    const before: Action[] = [];
    for (const a of g.actions) {
      if (a.kind === "pick") {
        const team = a.side === "blue" ? g.blueTeam : g.redTeam;
        pol.team[team] ??= {};
        bump(pol.team[team], a.champion);
        bump(pol.teamTotal, team);
        pol.patch[g.patch] ??= {};
        bump(pol.patch[g.patch], a.champion);
        bump(pol.patchTotal, g.patch);
        bump(pol.league, a.champion);
        pol.leagueTotal += 1;
        for (const c of conditions(before.filter((b) => b.side !== a.side))) {
          bump(pol.cond[c], a.champion);
          pol.condTotal[c] += 1;
        }
      }
      before.push(a);
    }
  }
  return pol;
}

function leagueRate(pol: Policy, name: string): number {
  return ((pol.league[name] ?? 0) + 1) / (pol.leagueTotal + CHAMPIONS.length);
}

export function patchRate(pol: Policy, patch: string, name: string): number {
  return ((pol.patch[patch]?.[name] ?? 0) + K_PATCH * leagueRate(pol, name)) / ((pol.patchTotal[patch] ?? 0) + K_PATCH);
}

export function teamRate(pol: Policy, team: string, patch: string, name: string): number {
  return ((pol.team[team]?.[name] ?? 0) + K_TEAM * patchRate(pol, patch, name)) / ((pol.teamTotal[team] ?? 0) + K_TEAM);
}

function lift(pol: Policy, cond: Cond, name: string): number {
  const base = leagueRate(pol, name);
  return ((pol.cond[cond][name] ?? 0) + K_COND * base) / (pol.condTotal[cond] + K_COND) / base;
}

export interface PickContext {
  team: string;
  side: Side;
  patch: string;
  actions: readonly Action[];
  legal: (name: string) => boolean;
}

function openRoles(ctx: PickContext): Role[] {
  return ROLES.filter((r) => !ctx.actions.some((a) => a.kind === "pick" && a.side === ctx.side && a.role === r));
}

function normalise(scored: Candidate[]): Candidate[] {
  const total = scored.reduce((s, c) => s + c.p, 0);
  return scored.map((c) => ({ ...c, p: total > 0 ? c.p / total : 0 })).sort((a, b) => b.p - a.p || a.champion.localeCompare(b.champion));
}

function byChampion(scored: Candidate[]): Candidate[] {
  const best = new Map<string, Candidate>();
  const mass = new Map<string, number>();
  for (const c of scored) {
    mass.set(c.champion, (mass.get(c.champion) ?? 0) + c.p);
    if (!best.has(c.champion) || best.get(c.champion)!.p < c.p) best.set(c.champion, c);
  }
  return [...best.values()].map((c) => ({ ...c, p: mass.get(c.champion)! }));
}

export function predictPick(pol: Policy, ctx: PickContext): Candidate[] {
  const roles = openRoles(ctx);
  const conds = conditions(ctx.actions.filter((a) => a.side !== ctx.side));
  const scored: Candidate[] = [];
  for (const c of CHAMPIONS) {
    if (!ctx.legal(c.name)) continue;
    const base = teamRate(pol, ctx.team, ctx.patch, c.name) * conds.reduce((m, k) => m * lift(pol, k, c.name), 1);
    for (const role of roles) scored.push({ champion: c.name, role, p: base * ROLE_FIT[playsRole(c.name, role)] });
  }
  return normalise(byChampion(scored));
}

export function frequencyBaseline(pol: Policy, ctx: PickContext): Candidate[] {
  const roles = openRoles(ctx);
  const scored: Candidate[] = [];
  for (const c of CHAMPIONS) {
    if (!ctx.legal(c.name)) continue;
    for (const role of roles) scored.push({ champion: c.name, role, p: patchRate(pol, ctx.patch, c.name) * ROLE_FIT[playsRole(c.name, role)] });
  }
  return normalise(byChampion(scored));
}
