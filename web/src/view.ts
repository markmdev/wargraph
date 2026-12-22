import type { Role } from "./champions.ts";
import { DRAFT_ORDER, stepAt, type Action, type Kind, type Side } from "./fearless.ts";
import type { Team } from "./history.ts";
import { sideTeam, type SeriesState } from "./scenario.ts";
import type { NewSeriesChoice } from "./series.ts";
import { evaluateLine, openRoom, type LineEval, type Room, type World } from "./warroom.ts";

export interface Step {
  index: number;
  kind: Kind;
  side: Side;
  team: Team;
  ordinal: number;
  role: Role | null;
}

export interface Notice {
  text: string;
  tone: "info" | "warn" | "locked";
  undo?: true;
}

export interface DeskView {
  world: World;
  series: SeriesState;
  room: Room;
  lines: LineEval[];
  current: LineEval;
  step: Step | null;
  review: boolean;
  shared: boolean;
  editable: boolean;
  assignable: boolean;
  canReopen: boolean;
  pinBlocked: string | null;
  target: Role | null;
  notice: Notice | null;
  unsaved: string | null;
}

export type { NewSeriesChoice } from "./series.ts";

export type Swap = "sides" | "firstPick";

export interface DeskActions {
  play(champion: string, role?: Role): void;
  target(role: Role | null): void;
  undo(): void;
  reopen(): void;
  autoDraft(): void;
  pin(): void;
  swap(what: Swap): void;
  viewLine(letter: string | null): void;
  lock(winnerTeamId: string): void;
  openGame(number: number | null): void;
  newSeries(choice: NewSeriesChoice): void;
  starter(): void;
  restoreSeries(): void;
  copyLink(): void;
  leaveShared(): void;
  adoptShared(): void;
  openEvidence(): void;
  openDossier(): void;
}

export interface ViewInput {
  series: SeriesState;
  line: string | null;
  game: number | null;
  shared: boolean;
  target: Role | null;
  notice: Notice | null;
  unsaved: string | null;
}

export const MAX_PINS = 6;

const sameStep = (a: Action, b: Action) => a.kind === b.kind && a.side === b.side && a.champion === b.champion && a.role === b.role;

export function pinBlocked(series: SeriesState): string | null {
  const draft = series.game?.actions ?? [];
  const twin = series.pinnedLines.some((line) => line.actions.length === draft.length && line.actions.every((a, i) => sameStep(a, draft[i])));
  if (twin) return "Already pinned";
  return series.pinnedLines.length >= MAX_PINS ? `Max ${MAX_PINS} lines pinned` : null;
}

export function buildView(world: World, input: ViewInput): DeskView {
  const { series } = input;
  const last = series.finishedGames.at(-1);
  const currentGame = series.game ?? last;
  const past = input.game !== null && input.game !== currentGame?.number ? series.finishedGames[input.game - 1] : undefined;
  const shown: SeriesState = past ? { ...series, finishedGames: series.finishedGames.slice(0, past.number - 1), game: past, pinnedLines: [] } : series;
  const room = openRoom(world, shown);
  const review = !series.game || past !== undefined;
  const draft = evaluateLine(room);
  const lines = review ? [draft] : [draft, ...shown.pinnedLines.map((line) => evaluateLine(room, line))];
  const current = lines.find((line) => line.letter === input.line) ?? draft;
  const index = current.actions.length;
  let step: Step | null = null;
  if (!review && index < DRAFT_ORDER.length) {
    const { kind, side } = stepAt(index, room.game.firstPick);
    const ordinal = current.actions.filter((a) => a.kind === kind && a.side === side).length + 1;
    const role = kind === "pick" ? (input.target ?? current.projection.actions[index].role ?? null) : null;
    step = { index, kind, side, team: sideTeam(room.game, side), ordinal, role };
  }
  const editable = !review && !input.shared;
  return {
    world,
    series,
    room,
    lines,
    current,
    step,
    review,
    shared: input.shared,
    editable,
    assignable: editable && room.game.actions.length === 0 && series.pinnedLines.length === 0,
    canReopen: !input.shared && last !== undefined &&
      (!series.game || past === last || (!review && input.line === null && series.game.actions.length === 0)),
    pinBlocked: review ? null : pinBlocked(series),
    target: step?.kind === "pick" ? input.target : null,
    notice: input.notice,
    unsaved: input.unsaved,
  };
}

export const lineKey = (line: LineEval) => line.letter ?? "draft";

export const sideLabel = (side: Side) => (side === "blue" ? "Blue" : "Red");

export const stepLabel = (step: Step) => `${sideLabel(step.side)} ${step.kind} ${step.ordinal}`;
