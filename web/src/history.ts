import { CHAMPIONS, ROLES, champ, playsRole, type Role } from "./champions.ts";
import { DRAFT_ORDER, other, stepSide, type Action, type GameRecord, type Side } from "./fearless.ts";
import { seeded, type Rng } from "./rng.ts";

export interface Team {
  readonly id: string;
  readonly name: string;
  readonly tag: string;
}

export const TEAMS: readonly Team[] = [
  { id: "cirrus", name: "Cirrus Vanguard", tag: "CV" },
  { id: "halcyon", name: "Halcyon Forge", tag: "HF" },
  { id: "atlas", name: "Atlas Meridian", tag: "AM" },
  { id: "kestrel", name: "Kestrel Union", tag: "KU" },
  { id: "ironbloom", name: "Ironbloom", tag: "IB" },
  { id: "solstice", name: "Solstice Nine", tag: "SN" },
  { id: "verdant", name: "Verdant Arc", tag: "VA" },
  { id: "polaris", name: "Polaris Sound", tag: "PS" },
  { id: "brightwater", name: "Brightwater", tag: "BW" },
  { id: "northgate", name: "Northgate", tag: "NG" },
];

export const OWN_TEAMS: readonly Team[] = [
  { id: "yours", name: "Your team", tag: "YOU" },
  { id: "theirs", name: "Opponent", tag: "OPP" },
];

export function teamById(id: string): Team {
  const team = [...TEAMS, ...OWN_TEAMS].find((t) => t.id === id);
  if (!team) throw new Error("Unknown team");
  return team;
}

export const PATCHES = ["6.04", "6.05", "6.06", "6.07"] as const;
export const CURRENT_PATCH = PATCHES[PATCHES.length - 1];
export const HISTORY_SEED = 20261202;

export type Dragon = "blue" | "red" | "neither";

export interface HistoryGame extends GameRecord {
  series: string;
  bestOf: number;
  patch: string;
  dragon: Dragon;
  gold: number[];
}

export type Comfort = Record<Role, Record<string, number>>;

const FIXED: Record<string, Partial<Record<Role, string[]>>> = {
  cirrus: {
    TOP: ["Kestrin", "Talus", "Cairn", "Ironvale", "Halbrecht", "Greave"],
    JNG: ["Corvid", "Sable", "Harrow", "Gloam", "Fenwick", "Nettle"],
    MID: ["Ember", "Tessera", "Rune", "Quasar", "Nocta", "Flux"],
    BOT: ["Bolt", "Lance", "Strafe", "Kite", "Dart", "Volley"],
    SUP: ["Anchorite", "Oriel", "Tidebell", "Halo", "Bulwark", "Vigil"],
  },
  halcyon: {
    TOP: ["Basalt", "Morrow", "Obelisk", "Greave", "Vantor", "Rampart"],
    JNG: ["Quarry", "Vesper", "Dusk", "Mire", "Thicket", "Lynx"],
    MID: ["Aether", "Iridel", "Prism", "Glint", "Quasar", "Sigil"],
    BOT: ["Falcon", "Arbalest", "Ricochet", "Quill", "Comet", "Kite"],
    SUP: ["Mender", "Cantor", "Psalm", "Halo", "Solace", "Lantern"],
  },
};

function shuffle<T>(rng: Rng, items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function comfortFor(team: string, rng: Rng): Comfort {
  const pool = (role: Role) => {
    const fixed = FIXED[team]?.[role];
    const names = fixed ?? shuffle(rng, CHAMPIONS.filter((c) => c.role === role).map((c) => c.name)).slice(0, 6);
    return Object.fromEntries(names.map((n, i) => [n, 1.6 * Math.pow(0.8, i) + 0.2 * rng()]));
  };
  return { TOP: pool("TOP"), JNG: pool("JNG"), MID: pool("MID"), BOT: pool("BOT"), SUP: pool("SUP") };
}

function metaFactor(patch: string): Record<string, number> {
  const rng = seeded(HISTORY_SEED ^ (Number(patch.replace(".", "")) * 7919));
  return Object.fromEntries(CHAMPIONS.map((c) => [c.name, 0.7 + 0.6 * rng()]));
}

function response(name: string, enemy: Action[]): number {
  const c = champ(name);
  const foes = enemy.map((a) => ({ c: champ(a.champion), role: a.role }));
  let f = 1;
  const earlyJungle = foes.some((x) => x.role === "JNG" && x.c.tempo >= 0.5);
  const scaling = foes.filter((x) => x.c.tags.includes("scaling")).length;
  const engage = foes.filter((x) => x.c.tags.includes("engage")).length;
  const earlyBot = foes.some((x) => (x.role === "BOT" || x.role === "SUP") && x.c.tempo >= 0.3);
  if (earlyJungle && c.tags.includes("peel")) f *= 2.1;
  if (earlyJungle && c.tags.includes("early")) f *= 1.35;
  if (earlyBot && c.tags.includes("peel")) f *= 1.4;
  if (scaling >= 2 && c.tags.includes("early")) f *= 1.8;
  if (scaling >= 2 && c.tags.includes("pick")) f *= 1.4;
  if (engage >= 2 && c.tags.includes("poke")) f *= 1.6;
  return f;
}

function drawWeighted(rng: Rng, entries: [string, Role, number][]): [string, Role] {
  const total = entries.reduce((s, e) => s + e[2], 0);
  let roll = rng() * total;
  for (const e of entries) {
    roll -= e[2];
    if (roll <= 0) return [e[0], e[1]];
  }
  const last = entries[entries.length - 1];
  return [last[0], last[1]];
}

export const ROLE_FIT = { primary: 1, flex: 0.18, off: 0.006 } as const;

function simulateDraft(rng: Rng, blue: string, red: string, firstPick: Side, locked: Set<string>, comfort: Record<string, Comfort>, meta: Record<string, number>): Action[] {
  const actions: Action[] = [];
  const team = (s: Side) => (s === "blue" ? blue : red);
  DRAFT_ORDER.forEach((step, i) => {
    const side = stepSide(i, firstPick);
    const used = new Set(actions.map((a) => a.champion));
    const mine = actions.filter((a) => a.kind === "pick" && a.side === side);
    const theirs = actions.filter((a) => a.kind === "pick" && a.side !== side);
    if (step.kind === "ban") {
      const foe = comfort[team(other(side))];
      const open = new Set(ROLES.filter((r) => !theirs.some((a) => a.role === r)));
      const entries: [string, Role, number][] = [];
      for (const role of open) for (const [n, w] of Object.entries(foe[role])) if (!locked.has(n) && !used.has(n)) entries.push([n, role, w * w * meta[n]]);
      if (!entries.length) for (const c of CHAMPIONS) if (!locked.has(c.name) && !used.has(c.name)) entries.push([c.name, c.role, 1]);
      const [name] = drawWeighted(rng, entries);
      actions.push({ kind: "ban", side, champion: name });
      return;
    }
    const open = ROLES.filter((r) => !mine.some((a) => a.role === r));
    const own = comfort[team(side)];
    const entries: [string, Role, number][] = [];
    for (const c of CHAMPIONS) {
      if (locked.has(c.name) || used.has(c.name)) continue;
      for (const role of open) {
        const fit = ROLE_FIT[playsRole(c.name, role)];
        const base = (own[role][c.name] ?? 0) + 0.08;
        entries.push([c.name, role, base * fit * meta[c.name] * response(c.name, theirs)]);
      }
    }
    const [name, role] = drawWeighted(rng, entries);
    actions.push({ kind: "pick", side, champion: name, role });
  });
  return actions;
}

export function bottomTempo(actions: readonly Action[], side: Side): number {
  return actions
    .filter((a) => a.kind === "pick" && a.side === side && (a.role === "JNG" || a.role === "BOT" || a.role === "SUP"))
    .reduce((s, a) => s + champ(a.champion).tempo, 0);
}

function dragonOf(rng: Rng, actions: Action[]): Dragon {
  const d = bottomTempo(actions, "red") - bottomTempo(actions, "blue");
  const scaling = actions.filter((a) => a.kind === "pick" && champ(a.champion).tags.includes("scaling")).length;
  const w: [Dragon, number][] = [
    ["red", Math.exp(0.42 * d)],
    ["blue", Math.exp(-0.42 * d)],
    ["neither", 0.16 + 0.07 * scaling],
  ];
  const total = w.reduce((s, x) => s + x[1], 0);
  let roll = rng() * total;
  for (const [k, v] of w) {
    roll -= v;
    if (roll <= 0) return k;
  }
  return "neither";
}

export const GOLD_MINUTES = 14;

function normal(rng: Rng): number {
  return Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
}

function earnedGoldDiff(rng: Rng, actions: readonly Action[], dragon: Dragon): number[] {
  const edge = bottomTempo(actions, "blue") - bottomTempo(actions, "red");
  const curve = [0];
  for (let m = 1; m <= GOLD_MINUTES; m++) {
    const lane = m < 3 ? 0.35 : 1;
    const objective = m >= 9 && dragon !== "neither" ? (dragon === "blue" ? 70 : -70) : 0;
    curve.push(curve[m - 1] + lane * 52 * edge + objective + 150 * normal(rng));
  }
  return curve.map((g) => Math.round(g));
}

export interface History {
  games: HistoryGame[];
  comfort: Record<string, Comfort>;
}

export function buildHistory(seed = HISTORY_SEED, seriesCount = 270): History {
  const rng = seeded(seed);
  const comfort = Object.fromEntries(TEAMS.map(({ id }) => [id, comfortFor(id, rng)]));
  const metas = Object.fromEntries(PATCHES.map((p) => [p, metaFactor(p)]));
  const games: HistoryGame[] = [];
  const goldRng = seeded(seed ^ 0x51ed27);
  for (let s = 0; s < seriesCount; s++) {
    const i = Math.floor(rng() * TEAMS.length);
    const j = (i + 1 + Math.floor(rng() * (TEAMS.length - 1))) % TEAMS.length;
    const teamA = TEAMS[i].id;
    const teamB = TEAMS[j].id;
    const bestOf = rng() < 0.3 ? 5 : 3;
    const patch = PATCHES[Math.min(PATCHES.length - 1, Math.floor((s / seriesCount) * PATCHES.length))];
    const series = `S${String(s + 1).padStart(3, "0")}`;
    const locked = new Set<string>();
    const wins: Record<string, number> = { [teamA]: 0, [teamB]: 0 };
    let holder = rng() < 0.5 ? teamA : teamB;
    for (let n = 1; Math.max(wins[teamA], wins[teamB]) < Math.floor(bestOf / 2) + 1; n++) {
      const challenger = holder === teamA ? teamB : teamA;
      const holderFirst = rng() < 0.56;
      const firstTeam = holderFirst ? holder : challenger;
      const blueTeam = rng() < 0.7 ? challenger : holder;
      const redTeam = blueTeam === teamA ? teamB : teamA;
      const firstPick: Side = firstTeam === blueTeam ? "blue" : "red";
      const actions = simulateDraft(rng, blueTeam, redTeam, firstPick, locked, comfort, metas[patch]);
      const tempoEdge = bottomTempo(actions, "blue") - bottomTempo(actions, "red");
      const winner: Side = rng() < 0.5 + 0.06 * tempoEdge ? "blue" : "red";
      const dragon = dragonOf(rng, actions);
      games.push({ number: n, firstPick, actions, winner, blueTeam, redTeam, series, bestOf, patch, dragon, gold: earnedGoldDiff(goldRng, actions, dragon) });
      for (const a of actions) if (a.kind === "pick") locked.add(a.champion);
      const winTeam = winner === "blue" ? blueTeam : redTeam;
      wins[winTeam] += 1;
      holder = winTeam === teamA ? teamB : teamA;
    }
  }
  return { games, comfort };
}
