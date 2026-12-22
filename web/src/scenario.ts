import { EXAMPLE, type Catalog, type Role } from "./champions.ts";
import { locksBefore, needed, winsOf, type Action, type GameRecord, type Side } from "./fearless.ts";
import { CURRENT_PATCH, teamById, type Team } from "./history.ts";
import { LEAGUE } from "./league.ts";

export const BEST_OF = 5;
export const PATCH = CURRENT_PATCH;

export type CurrentGame = Readonly<Pick<GameRecord, "number" | "firstPick" | "blueTeam" | "redTeam" | "actions">>;
export type FinishedGame = CurrentGame & { readonly winner: Side; readonly pinnedLines?: readonly PinnedLine[]; readonly picksOnly?: true };

export interface PinnedLine {
  readonly letter: string;
  readonly actions: readonly Action[];
}

export type RolePools = Readonly<Record<Role, readonly string[]>>;

export interface TeamPools {
  readonly teamA: RolePools;
  readonly teamB: RolePools;
}

export interface SeriesState {
  readonly teamA: string;
  readonly teamB: string;
  readonly nameA?: string;
  readonly nameB?: string;
  readonly pools?: TeamPools;
  readonly finishedGames: readonly FinishedGame[];
  readonly game: CurrentGame | null;
  readonly pinnedLines: readonly PinnedLine[];
}

export const catalogOf = ({ pools }: Pick<SeriesState, "pools">): Catalog => (pools ? LEAGUE : EXAMPLE);

export function seriesTeamName(series: SeriesState, teamId: string): string {
  const label = teamId === series.teamA ? series.nameA : teamId === series.teamB ? series.nameB : undefined;
  return label ?? teamById(teamId).name;
}

export function activeGame(series: SeriesState): CurrentGame {
  if (!series.game) throw new Error("The series is over");
  return series.game;
}

export function sideTeam(game: CurrentGame, side: Side): Team {
  return teamById(side === "blue" ? game.blueTeam : game.redTeam);
}

export function score(series: SeriesState): [number, number] {
  const wins = winsOf(series.finishedGames);
  return [wins[series.teamA] ?? 0, wins[series.teamB] ?? 0];
}

export function futureGames(series: SeriesState): { number: number; conditional: boolean }[] {
  if (!series.game) return [];
  const earliestFinish = series.finishedGames.length + needed(BEST_OF) - Math.max(...score(series));
  const future = [];
  for (let n = series.game.number + 1; n <= BEST_OF; n++) future.push({ number: n, conditional: n > earliestFinish });
  return future;
}

export function vault(series: SeriesState): Set<string> {
  return locksBefore(series.finishedGames, series.finishedGames.length + 1);
}
