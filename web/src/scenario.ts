import { champ, type Role } from "./champions.ts";
import { DRAFT_ORDER, other, stepSide, type Action, type GameRecord, type Side } from "./fearless.ts";
import { CURRENT_PATCH, THEM, US } from "./history.ts";

function assemble(firstPick: Side, names: string[]): Action[] {
  return names.map((name, i) => {
    const kind = DRAFT_ORDER[i].kind;
    const side = stepSide(i, firstPick);
    return kind === "pick" ? { kind, side, champion: name, role: champ(name).role } : { kind, side, champion: name };
  });
}

function assembleRoles(firstPick: Side, entries: (string | [string, Role])[]): Action[] {
  return entries.map((entry, i) => {
    const kind = DRAFT_ORDER[i].kind;
    const side = stepSide(i, firstPick);
    const [name, role] = typeof entry === "string" ? [entry, champ(entry).role] : entry;
    return kind === "pick" ? { kind, side, champion: name, role } : { kind, side, champion: name };
  });
}

export const BEST_OF = 5;
export const PATCH = CURRENT_PATCH;

const G1: GameRecord = {
  number: 1,
  firstPick: "blue",
  blueTeam: US,
  redTeam: THEM,
  winner: "blue",
  actions: assemble("blue", [
    "Lynx", "Harrow", "Glint", "Dart", "Psalm", "Tether",
    "Corvid", "Falcon", "Aether", "Bolt", "Anchorite", "Quarry",
    "Gloam", "Comet", "Nocta", "Obelisk",
    "Basalt", "Ember", "Kestrin", "Mender",
  ]),
};

const G2: GameRecord = {
  number: 2,
  firstPick: "red",
  blueTeam: US,
  redTeam: THEM,
  winner: "red",
  actions: assemble("red", [
    "Harrow", "Prism", "Wraithe", "Mire", "Tether", "Solace",
    "Iridel", "Sable", "Lance", "Vesper", "Arbalest", "Oriel",
    "Psalm", "Ironvale", "Quill", "Volley",
    "Talus", "Morrow", "Cantor", "Tessera",
  ]),
};

const G3_PLAYED: GameRecord = {
  number: 3,
  firstPick: "red",
  blueTeam: THEM,
  redTeam: US,
  winner: "red",
  actions: assembleRoles("red", [
    "Thicket", "Gloam", "Glint", "Nocta", "Psalm", "Dart",
    "Rune", "Dusk", "Ricochet", "Harrow", "Strafe", "Obelisk",
    "Halo", "Mire", "Cipher", "Tether",
    "Solace", "Tidebell", "Cairn", "Helix",
  ]),
};

export interface Branch {
  id: "a" | "b" | "c";
  letter: string;
  name: string;
  intent: string;
  now: [string, Role][];
  later: { role: Role; prefer: string[] }[];
}

export interface CurrentGame {
  number: number;
  firstPick: Side;
  blueTeam: string;
  redTeam: string;
  us: Side;
  holder: string;
  actions: Action[];
}

export interface Scenario {
  id: "g3" | "g4";
  tab: string;
  tabShort: string;
  title: string;
  seat: string;
  seatShort: string;
  selection: string;
  score: [number, number];
  prior: GameRecord[];
  game: CurrentGame;
  ban: string;
  branches: Branch[];
  basis: string | null;
}

const G3_SCENARIO: Scenario = {
  id: "g3",
  tab: "Game 3 · 1–1",
  tabShort: "G3",
  title: "Game 3 · pick the line that survives Fearless",
  seat: `${US} · red side · first pick`,
  seatShort: "CV · red · first pick · series 1–1",
  selection: "held First Selection, took pick order",
  score: [1, 1],
  prior: [G1, G2],
  game: {
    number: 3,
    firstPick: "red",
    blueTeam: THEM,
    redTeam: US,
    us: "red",
    holder: US,
    actions: assemble("red", ["Thicket", "Gloam", "Glint", "Nocta", "Psalm", "Dart", "Rune", "Dusk", "Ricochet"]),
  },
  ban: "Gloam",
  basis: null,
  branches: [
    {
      id: "a",
      letter: "A",
      name: "Early tempo jungle",
      intent: "Harrow + Strafe now · contest the first dragon",
      now: [["Harrow", "JNG"], ["Strafe", "BOT"]],
      later: [
        { role: "SUP", prefer: ["Tidebell", "Vigil", "Bulwark"] },
        { role: "TOP", prefer: ["Cairn", "Halbrecht", "Greave"] },
      ],
    },
    {
      id: "b",
      letter: "B",
      name: "Scaling front line",
      intent: "Ironvale + Kite now · take their comfort carries",
      now: [["Ironvale", "TOP"], ["Kite", "BOT"]],
      later: [
        { role: "SUP", prefer: ["Halo", "Bulwark", "Vigil"] },
        { role: "JNG", prefer: ["Fenwick", "Nettle", "Harrow"] },
      ],
    },
    {
      id: "c",
      letter: "C",
      name: "Off-meta flex",
      intent: "Lantern to jungle + Strafe · untested role swap",
      now: [["Lantern", "JNG"], ["Strafe", "BOT"]],
      later: [
        { role: "SUP", prefer: ["Bulwark", "Vigil", "Tidebell"] },
        { role: "TOP", prefer: ["Greave", "Halbrecht", "Cairn"] },
      ],
    },
  ],
};

const G4_SCENARIO: Scenario = {
  id: "g4",
  tab: "Game 4 · 2–1",
  tabShort: "G4",
  title: "Game 4 · close it out with 30 picks locked",
  seat: `${US} · blue side · first pick`,
  seatShort: "CV · blue · first pick · series 2–1",
  selection: "after HF held First Selection and took red",
  score: [2, 1],
  prior: [G1, G2, G3_PLAYED],
  game: {
    number: 4,
    firstPick: "blue",
    blueTeam: US,
    redTeam: THEM,
    us: "blue",
    holder: THEM,
    actions: assembleRoles("blue", ["Quill", "Gloam", "Prism", "Kite", "Lynx", "Halbrecht", "Nocta", "Vantor", ["Psalm", "SUP"]]),
  },
  ban: "Kite",
  basis: null,
  branches: [
    {
      id: "a",
      letter: "A",
      name: "Tempo bot side",
      intent: "Nettle + Dart now · take the first dragon and end it",
      now: [["Nettle", "JNG"], ["Dart", "BOT"]],
      later: [
        { role: "SUP", prefer: ["Vigil", "Bulwark", "Halo"] },
        { role: "TOP", prefer: ["Greave", "Ironvale", "Sunder"] },
      ],
    },
    {
      id: "b",
      letter: "B",
      name: "Front line and peel",
      intent: "Ironvale + Volley now · play for 25-minute fights",
      now: [["Ironvale", "TOP"], ["Volley", "BOT"]],
      later: [
        { role: "SUP", prefer: ["Bulwark", "Halo", "Vigil"] },
        { role: "JNG", prefer: ["Fenwick", "Nettle", "Rook"] },
      ],
    },
    {
      id: "c",
      letter: "C",
      name: "Off-meta flex",
      intent: "Vigil to top + Dart · untested role swap",
      now: [["Vigil", "TOP"], ["Dart", "BOT"]],
      later: [
        { role: "SUP", prefer: ["Bulwark", "Halo", "Cantor"] },
        { role: "JNG", prefer: ["Fenwick", "Nettle", "Rook"] },
      ],
    },
  ],
};

export const SCENARIOS: readonly Scenario[] = [G3_SCENARIO, G4_SCENARIO];

export const them = (s: Scenario): Side => other(s.game.us);

export function sideTeam(s: Scenario, side: Side): string {
  return side === "blue" ? s.game.blueTeam : s.game.redTeam;
}

export function futureGames(s: Scenario): { number: number; conditional: boolean }[] {
  const lead = Math.max(...s.score);
  const out: { number: number; conditional: boolean }[] = [];
  for (let n = s.game.number + 1; n <= BEST_OF; n++) out.push({ number: n, conditional: n > s.game.number + 1 || lead + 1 >= 3 });
  return out;
}
