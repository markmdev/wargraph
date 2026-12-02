import { champ, playsRole, type Role } from "./champions.ts";
import { bandText } from "./cohort.ts";
import { legalNow, other, type Action } from "./fearless.ts";
import { THEM, US } from "./history.ts";
import { macroCohort, type MacroCohort } from "./macro.ts";
import { offEvidence, openRoles, pools, project, type Projection, type Room } from "./warroom.ts";

export type PlannerId = "tempo" | "scaling" | "starve";

export interface PlannerSpec {
  id: PlannerId;
  name: string;
  objective: string;
  raid: boolean;
}

export const PLANNERS: readonly PlannerSpec[] = [
  { id: "tempo", name: "Early-Tempo", objective: "Win bot side before 14:00", raid: false },
  { id: "scaling", name: "Scaling Teamfight", objective: "Front line that answers their comp", raid: false },
  { id: "starve", name: "Pool-Starvation", objective: "Drain their next-game comfort", raid: true },
];

export type Line = [string, Role][];

export interface Proposal {
  spec: PlannerSpec;
  line: Line;
  projection: Projection;
  macro: MacroCohort;
  nodes: number;
  leaves: number;
  value: number;
}

export type Status = "scored" | "refused" | "illegal";

export interface Judged extends Proposal {
  status: Status;
  reasons: string[];
  rate: number | null;
  band: string | null;
  changes: number;
  call: "prep" | "tie" | null;
}

export const MAX_CHANGES = 2;
const BEAM = 8;
const LEAVES = 16;
const ANCHOR = 0.15;

export function changesFrom(line: Line, coach: Line): number {
  const names = new Set(coach.map(([n]) => n));
  return line.filter(([n]) => !names.has(n)).length;
}

function candidates(room: Room, spec: PlannerSpec, role: Role, used: Set<string>): string[] {
  const legal = legalNow(room.scenario.game.actions, room.locks);
  const own = room.world.pools[US][role];
  const extra = spec.raid ? Object.values(room.world.pools[THEM]).flat().filter((n) => !own.includes(n)) : [];
  return [...new Set([...own, ...extra])].filter((n) => legal(n) && !used.has(n) && playsRole(n, role) !== "off");
}

const frontValue = (name: string) => -champ(name).tempo + 0.35 * champ(name).tags.filter((t) => t === "engage" || t === "peel").length;

function partial(room: Room, spec: PlannerSpec, line: Line, coach: Line): number {
  const anchor = -ANCHOR * changesFrom(line, coach);
  switch (spec.id) {
    case "tempo":
      return anchor + line.reduce((s, [n, r]) => s + champ(n).tempo * (r === "TOP" ? 0.3 : 1), 0);
    case "scaling":
      return anchor + line.reduce((s, [n]) => s + frontValue(n), 0);
    case "starve":
      return anchor + line.reduce((s, [n, r]) => s + (room.world.played[THEM]?.[r]?.[n] ?? 0) / 10, 0);
  }
}

export function threatOf(actions: readonly Action[], us: "blue" | "red") {
  const foes = actions.filter((a) => a.kind === "pick" && a.side === other(us)).map((a) => ({ c: champ(a.champion), role: a.role }));
  return {
    dive: foes.filter((x) => x.c.tempo >= 0.4 && (x.role === "JNG" || x.c.tags.includes("pick"))).length,
    engage: foes.filter((x) => x.c.tags.includes("engage")).length,
    scaling: foes.filter((x) => x.c.tags.includes("scaling")).length,
  };
}

function scalingAnswer(p: Projection, us: "blue" | "red"): number {
  const threat = threatOf(p.actions, us);
  const mine = p.actions.filter((a) => a.kind === "pick" && a.side === us).map((a) => champ(a.champion));
  const peel = mine.filter((c) => c.tags.includes("peel")).length;
  const engage = mine.filter((c) => c.tags.includes("engage")).length;
  const poke = mine.filter((c) => c.tags.includes("poke")).length;
  return mine.reduce((s, c) => s - c.tempo, 0) + 0.6 * Math.min(peel, threat.dive) + 0.45 * Math.min(engage, threat.scaling) + 0.4 * Math.min(poke, threat.engage) + 0.15 * (peel + engage);
}

function full(room: Room, spec: PlannerSpec, p: Projection, line: Line, coach: Line): number {
  const anchor = -ANCHOR * changesFrom(line, coach);
  const us = room.scenario.game.us;
  if (spec.id === "tempo") {
    const bt = (side: string) => p.actions.filter((a) => a.kind === "pick" && a.side === side && (a.role === "JNG" || a.role === "BOT" || a.role === "SUP")).reduce((s, a) => s + champ(a.champion).tempo, 0);
    return anchor + bt(us) - bt(other(us));
  }
  if (spec.id === "scaling") return anchor + scalingAnswer(p, us);
  const next = pools(room, p.actions)[1];
  if (!next) return anchor;
  const theirs = Object.values(next.cells).reduce((s, c) => s + c.them.length, 0);
  const ourFloor = Math.min(...Object.values(next.cells).map((c) => c.us.length));
  return anchor - theirs + 0.5 * ourFloor;
}

export function search(room: Room, spec: PlannerSpec, coach: Line): Proposal {
  const open = openRoles(room.scenario.game.actions, room.scenario.game.us);
  const nowCount = Math.min(2, open.length);
  let beam: { line: Line; score: number }[] = [{ line: [], score: 0 }];
  let nodes = 0;
  for (let depth = 0; depth < open.length; depth++) {
    const next: { line: Line; score: number }[] = [];
    for (const node of beam) {
      const used = new Set(node.line.map(([n]) => n));
      const filled = new Set(node.line.map(([, r]) => r));
      for (const role of open) {
        if (filled.has(role)) continue;
        for (const name of candidates(room, spec, role, used)) {
          nodes += 1;
          const line: Line = [...node.line, [name, role]];
          if (changesFrom(line, coach) > MAX_CHANGES) continue;
          next.push({ line, score: partial(room, spec, line, coach) });
        }
      }
    }
    const unique = new Map<string, { line: Line; score: number }>();
    for (const n of next) {
      const key = n.line.slice(0, nowCount).map((x) => x.join(":")).sort().join("|") + "#" + n.line.slice(nowCount).map((x) => x.join(":")).sort().join("|");
      const prev = unique.get(key);
      if (!prev || n.score > prev.score) unique.set(key, n);
    }
    const ranked = [...unique.values()].sort((a, b) => b.score - a.score || a.line.join().localeCompare(b.line.join()));
    beam = ranked.slice(0, depth === open.length - 1 ? LEAVES : BEAM);
  }
  let best: Proposal | null = null;
  for (const leaf of beam) {
    const plan = { now: leaf.line.slice(0, nowCount), later: leaf.line.slice(nowCount).map(([n, r]) => ({ role: r, prefer: [n] })) };
    const projection = project(room, plan);
    if (changesFrom(projection.line, coach) > MAX_CHANGES) continue;
    const value = full(room, spec, projection, projection.line, coach);
    if (!best || value > best.value + 1e-9) {
      best = { spec, line: projection.line, projection, macro: macroCohort(room.world.history.games, projection.actions, room.scenario.game.us), nodes, leaves: beam.length, value };
    }
  }
  if (!best) throw new Error(`${spec.name} found no legal line`);
  return best;
}

export function judge(room: Room, p: Proposal, coach: Line): Omit<Judged, "call"> {
  const changes = changesFrom(p.line, coach);
  if (!p.projection.verdict.legal) return { ...p, status: "illegal", reasons: p.projection.verdict.reasons, rate: null, band: null, changes };
  const evidence = offEvidence(room.world, p.line);
  if (!p.macro.floor.pass || evidence.length) {
    const reasons = [...(p.macro.floor.pass ? [] : [`${p.macro.label}: ${p.macro.floor.reasons[0]}`]), ...evidence];
    return { ...p, status: "refused", reasons, rate: null, band: null, changes };
  }
  const rate = p.macro.rates![room.scenario.game.us];
  return { ...p, status: "scored", reasons: [], rate, band: bandText(rate), changes };
}

export function compete(room: Room, coach: Line): Judged[] {
  const judged = PLANNERS.map((spec) => judge(room, search(room, spec, coach), coach));
  const scored = judged.filter((j) => j.status === "scored").sort((a, b) => b.rate! - a.rate! || a.changes - b.changes);
  const top = scored[0];
  return judged.map((j) => ({
    ...j,
    call: !top || j.status !== "scored" ? null : j === top ? "prep" : j.band === top.band ? "tie" : null,
  }));
}

export const lineText = (line: Line) => line.map(([n]) => n).join(" · ");
