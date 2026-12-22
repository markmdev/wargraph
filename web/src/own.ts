import { ROLES, type Role } from "./champions.ts";
import { checkPicks, locksBefore, other, seriesOver, type Action, type Side } from "./fearless.ts";
import { OWN_TEAMS } from "./history.ts";
import { LEAGUE } from "./league.ts";
import { BEST_OF, seriesTeamName, type FinishedGame, type RolePools, type SeriesState, type TeamPools } from "./scenario.ts";
import { startGame, teamLabelText, type Assignment } from "./series.ts";

export interface EarlierGame {
  readonly side: Side;
  readonly winner: Side;
  readonly picksA: readonly string[];
  readonly picksB: readonly string[];
}

export interface OwnTeams {
  readonly nameA?: string;
  readonly nameB?: string;
  readonly pools: TeamPools;
}

export interface OwnSeries extends OwnTeams, Assignment {
  readonly earlier: readonly EarlierGame[];
}

export const EMPTY_POOLS: RolePools = { TOP: [], JNG: [], MID: [], BOT: [], SUP: [] };
const [YOURS, THEIRS] = OWN_TEAMS;

function checkPools(pools: RolePools) {
  for (const role of ROLES) {
    if (new Set(pools[role]).size !== pools[role].length) throw new Error("A champion is in the same pool twice");
    for (const name of pools[role]) if (!LEAGUE.byName.has(name)) throw new Error(`${name} is not a champion`);
  }
}

function named({ nameA, nameB, pools }: OwnTeams): Pick<SeriesState, "nameA" | "nameB" | "pools"> {
  checkPools(pools.teamA);
  checkPools(pools.teamB);
  return { nameA: teamLabelText(nameA), nameB: teamLabelText(nameB), pools };
}

function finish(series: SeriesState, game: EarlierGame): FinishedGame {
  const number = series.finishedGames.length + 1;
  const picks = (names: readonly string[], side: Side, team: string): Action[] => {
    if (names.length !== ROLES.length) throw new Error(`Game ${number}: ${seriesTeamName(series, team)} needs 5 picks, has ${names.length}`);
    return names.map((champion, i) => ({ kind: "pick", side, champion, role: ROLES[i] }));
  };
  const actions = [...picks(game.picksA, game.side, series.teamA), ...picks(game.picksB, other(game.side), series.teamB)];
  const { legal, reasons } = checkPicks(actions, locksBefore(series.finishedGames, number), LEAGUE);
  if (!legal) throw new Error(`Game ${number}: ${reasons[0]}`);
  return { ...startGame(series.teamA, series.teamB, number, { firstSide: game.side, firstPick: "blue" }), actions, winner: game.winner, picksOnly: true };
}

export function createOwnSeries(own: OwnSeries): SeriesState {
  let series: SeriesState = { teamA: YOURS.id, teamB: THEIRS.id, ...named(own), finishedGames: [], game: null, pinnedLines: [] };
  for (const game of own.earlier) {
    if (seriesOver(series.finishedGames, BEST_OF)) throw new Error("The series ends at three wins");
    series = { ...series, finishedGames: [...series.finishedGames, finish(series, game)] };
  }
  if (seriesOver(series.finishedGames, BEST_OF)) throw new Error("One team already has three wins, so there is no game left to draft");
  return { ...series, game: startGame(series.teamA, series.teamB, series.finishedGames.length + 1, own) };
}

export function editOwnTeams(series: SeriesState, teams: OwnTeams): SeriesState {
  if (!series.pools) throw new Error("Only your own series has teams to edit");
  return { ...series, ...named(teams) };
}

export function earlierGame(series: SeriesState, game: FinishedGame): EarlierGame {
  const side: Side = game.blueTeam === series.teamA ? "blue" : "red";
  const picks = (of: Side) => ROLES.map((role: Role) => {
    const pick = game.actions.find((a) => a.side === of && a.role === role);
    if (!pick) throw new Error(`Game ${game.number} has no ${of} ${role} pick`);
    return pick.champion;
  });
  return { side, winner: game.winner, picksA: picks(side), picksB: picks(other(side)) };
}
