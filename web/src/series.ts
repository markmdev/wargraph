import type { Role } from "./champions.ts";
import { assertDraft, DRAFT_ORDER, other, seriesOver, stepAt, type Action, type Side } from "./fearless.ts";
import { TEAMS } from "./history.ts";
import { openRoles } from "./policy.ts";
import { activeGame, BEST_OF, catalogOf, vault, type CurrentGame, type FinishedGame, type PinnedLine, type SeriesState } from "./scenario.ts";
import { openRoom, project, type World } from "./warroom.ts";

export type { SeriesState, PinnedLine, CurrentGame, FinishedGame } from "./scenario.ts";
export { seriesTeamName } from "./scenario.ts";

export interface Assignment {
  firstSide: Side;
  firstPick: Side;
}

export type NewSeriesChoice = Assignment & Pick<SeriesState, "teamA" | "teamB" | "nameA" | "nameB">;

export function startGame(teamA: string, teamB: string, number: number, { firstSide, firstPick }: Assignment): CurrentGame {
  if (![firstSide, firstPick].every((s) => s === "red" || s === "blue")) throw new Error("Select a valid side and first pick");
  return {
    number,
    blueTeam: firstSide === "blue" ? teamA : teamB,
    redTeam: firstSide === "red" ? teamA : teamB,
    firstPick,
    actions: [],
  };
}

export const teamLabelText = (name = "") => Array.from(name.trim()).slice(0, 32).join("").trimEnd() || undefined;

export function createNewSeries(options: NewSeriesChoice): SeriesState {
  const { teamA, teamB } = options;
  for (const id of [teamA, teamB]) if (!TEAMS.some((t) => t.id === id)) throw new Error("Unknown team");
  if (teamA === teamB) throw new Error("Choose two different teams");
  return {
    teamA, teamB, nameA: teamLabelText(options.nameA), nameB: teamLabelText(options.nameB),
    finishedGames: [], game: startGame(teamA, teamB, 1, options), pinnedLines: [],
  };
}

export function setAssignment(series: SeriesState, assignment: Assignment): SeriesState {
  const game = activeGame(series);
  if (game.actions.length || series.pinnedLines.length) throw new Error("Choose sides before drafting or pinning a line");
  return { ...series, game: startGame(series.teamA, series.teamB, game.number, assignment) };
}

function withActions(series: SeriesState, actions: readonly Action[]): SeriesState {
  const game = activeGame(series);
  assertDraft(actions, game.firstPick, vault(series), catalogOf(series));
  return { ...series, game: { ...game, actions } };
}

export function landingRole(series: SeriesState, actions: readonly Action[], side: Side, champion: string): Role {
  const c = catalogOf(series).byName.get(champion);
  if (!c) throw new Error(`Unknown champion ${champion}`);
  const open = openRoles(actions, side);
  const { blueTeam, redTeam } = activeGame(series);
  const pool = series.pools?.[(side === "blue" ? blueTeam : redTeam) === series.teamA ? "teamA" : "teamB"];
  const pooled = pool ? [c.role, ...c.flex, ...open].filter((r) => pool[r].includes(champion)) : [];
  return [...pooled, c.role, ...c.flex].find((r) => open.includes(r)) ?? open[0];
}

export function applyAction(series: SeriesState, input: string | Action, role?: Role): SeriesState {
  const { actions, firstPick } = activeGame(series);
  if (actions.length >= DRAFT_ORDER.length) throw new Error("Draft already complete");
  const step = stepAt(actions.length, firstPick);
  const champion = typeof input === "string" ? input : input.champion;
  const action: Action = typeof input === "string" ? { ...step, champion } : { ...input };
  if (role !== undefined) action.role = role;
  if (typeof input === "string" && step.kind === "pick" && action.role === undefined) action.role = landingRole(series, actions, step.side, champion);
  return withActions(series, [...actions, action]);
}

export function movePick(series: SeriesState, index: number, role: Role): SeriesState {
  const { actions } = activeGame(series);
  const pick = actions[index];
  if (pick?.kind !== "pick") throw new Error("Choose a pick to move");
  return withActions(series, actions.map((action) => {
    if (action === pick) return { ...action, role };
    if (action.side === pick.side && action.role === role) return { ...action, role: pick.role };
    return action;
  }));
}

export function undoAction(series: SeriesState): SeriesState {
  const game = activeGame(series);
  return game.actions.length ? withActions(series, game.actions.slice(0, -1)) : series;
}

export function autoDraftRemaining(series: SeriesState, world: World): SeriesState {
  return withActions(series, project(openRoom(world, series)).actions);
}

export { autoDraftRemaining as autoDraftGame };

export function lineLetter(index: number): string {
  let letter = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) letter = String.fromCharCode(65 + (n - 1) % 26) + letter;
  return letter;
}

export function pinLine(series: SeriesState): SeriesState {
  const { actions } = activeGame(series);
  const line = { letter: lineLetter(series.pinnedLines.length), actions: actions.map((a) => ({ ...a })) };
  return { ...series, pinnedLines: [...series.pinnedLines, line] };
}

export function pinnedLine(series: SeriesState, letter: string): PinnedLine {
  const line = series.pinnedLines.find((l) => l.letter === letter);
  if (!line) throw new Error("Unknown pinned line");
  return line;
}

export function restoreLine(series: SeriesState, letter: string): SeriesState {
  return withActions(series, pinnedLine(series, letter).actions);
}

export function lockGame(series: SeriesState, winnerTeamId: string, next?: Assignment): SeriesState {
  const game = activeGame(series);
  if (game.actions.length !== DRAFT_ORDER.length) throw new Error("Complete all 20 draft steps before locking the game");
  if (winnerTeamId !== series.teamA && winnerTeamId !== series.teamB) throw new Error("Winner must be a team in this series");
  assertDraft(game.actions, game.firstPick, vault(series), catalogOf(series));
  const finished: FinishedGame = {
    ...game,
    winner: winnerTeamId === game.blueTeam ? "blue" : "red",
    ...(series.pinnedLines.length ? { pinnedLines: series.pinnedLines } : {}),
  };
  const finishedGames = [...series.finishedGames, finished];
  const assignment = next ?? { firstSide: game.blueTeam === series.teamA ? "blue" : "red", firstPick: other(finished.winner) };
  return {
    ...series,
    finishedGames,
    game: seriesOver(finishedGames, BEST_OF) ? null : startGame(series.teamA, series.teamB, game.number + 1, assignment),
    pinnedLines: [],
  };
}

export function reopenGame(series: SeriesState): SeriesState {
  const finished = series.finishedGames.at(-1);
  if (!finished) throw new Error("No finished game to reopen");
  if (finished.picksOnly) throw new Error("A game entered as picks has no draft to reopen");
  const { winner, pinnedLines = [], ...game } = finished;
  return { ...series, finishedGames: series.finishedGames.slice(0, -1), game, pinnedLines };
}

function starter(): SeriesState {
  const draft = (s: SeriesState, names: string[]) => names.reduce((state, name) => applyAction(state, name), s);
  const start = createNewSeries({ teamA: "cirrus", teamB: "halcyon", firstSide: "blue", firstPick: "blue" });
  const first = draft(start, [
    "Lynx", "Harrow", "Glint", "Dart", "Psalm", "Tether",
    "Corvid", "Falcon", "Aether", "Bolt", "Anchorite", "Quarry",
    "Gloam", "Comet", "Nocta", "Obelisk", "Basalt", "Ember", "Kestrin", "Mender",
  ]);
  const second = draft(lockGame(first, start.teamA), [
    "Harrow", "Prism", "Wraithe", "Mire", "Tether", "Solace",
    "Iridel", "Sable", "Lance", "Vesper", "Arbalest", "Oriel",
    "Psalm", "Ironvale", "Quill", "Volley", "Talus", "Morrow", "Cantor", "Tessera",
  ]);
  const current = draft(lockGame(second, start.teamB, { firstSide: "red", firstPick: "red" }), [
    "Thicket", "Gloam", "Glint", "Nocta", "Psalm", "Dart", "Rune", "Dusk", "Ricochet",
  ]);
  const a = pinLine(draft(current, ["Harrow", "Strafe"]));
  const b = pinLine(draft({ ...current, pinnedLines: a.pinnedLines }, ["Ironvale", "Kite"]));
  return { ...current, pinnedLines: b.pinnedLines };
}

export const STARTER_SERIES = starter();
