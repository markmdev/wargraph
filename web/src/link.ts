import { ROLES, type Catalog, type Role } from "./champions.ts";
import { assertDraft, DRAFT_ORDER, type Action, type Side } from "./fearless.ts";
import { OWN_TEAMS } from "./history.ts";
import { LEAGUE } from "./league.ts";
import { createOwnSeries, earlierGame, type EarlierGame } from "./own.ts";
import { activeGame, catalogOf, vault, type CurrentGame, type RolePools, type SeriesState } from "./scenario.ts";
import { createNewSeries, lineLetter, lockGame, pinnedLine, setAssignment } from "./series.ts";

export interface LinkView {
  line?: string | null;
  game?: number | null;
  section?: string | null;
}

export type Link =
  | ({ ok: true; series: SeriesState } & Required<LinkView>)
  | { ok: false; code: "format" | "illegal" | "corrupt"; reason: string };

function checksum(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
}

const LEAGUE_NAMES: ReadonlyMap<string, string> = new Map(LEAGUE.champions.map((c) => [c.id, c.name]));

function idOf({ byName }: Catalog, name: string): string {
  return byName.get(name)?.id ?? name;
}

function steps(actions: readonly Action[], catalog: Catalog): string[] {
  return actions.map((a) => [a.side, idOf(catalog, a.champion), ...(a.kind === "pick" ? [a.role] : [])].join("-"));
}

const list = (names: readonly string[]) => names.map((name) => idOf(LEAGUE, name)).join("-");
const readList = (text: string) => (text ? text.split("-").map((id) => LEAGUE_NAMES.get(id) ?? id) : []);
const poolText = (pools: RolePools) => ROLES.map((role) => list(pools[role])).join(".");

function readPools(text: string | null): RolePools {
  const cells = (text ?? "").split(".");
  if (cells.length !== ROLES.length) throw new Error("Invalid comfort pools");
  const [TOP, JNG, MID, BOT, SUP] = cells.map(readList);
  return { TOP, JNG, MID, BOT, SUP };
}

function readEarlier(text: string): EarlierGame {
  const [side, winner, picksA = "", picksB = "", ...rest] = text.split(".");
  if ((side !== "blue" && side !== "red") || (winner !== "blue" && winner !== "red") || rest.length) throw new Error("Invalid earlier game");
  return { side, winner, picksA: readList(picksA), picksB: readList(picksB) };
}

export function encodeLink(series: SeriesState, view: LinkView = {}): string {
  const q = new URLSearchParams({ series: `1.${series.teamA}.${series.teamB}` });
  if (series.nameA) q.set("nameA", series.nameA);
  if (series.nameB) q.set("nameB", series.nameB);
  const catalog = catalogOf(series);
  if (series.pools) {
    q.set("poolA", poolText(series.pools.teamA));
    q.set("poolB", poolText(series.pools.teamB));
  }
  const assignment = (g: CurrentGame) => [g.blueTeam === series.teamA ? "blue" : "red", g.firstPick];
  for (const g of series.finishedGames) {
    if (g.picksOnly) {
      const { side, winner, picksA, picksB } = earlierGame(series, g);
      q.append("earlier", [side, winner, list(picksA), list(picksB)].join("."));
      continue;
    }
    q.append("played", [...assignment(g), g.winner, ...steps(g.actions, catalog)].join("."));
    for (const line of g.pinnedLines ?? []) q.append(`pin${g.number}`, steps(line.actions, catalog).join("."));
  }
  if (series.game) q.set("draft", [...assignment(series.game), ...steps(series.game.actions, catalog)].join("."));
  for (const line of series.pinnedLines) q.append("pin", steps(line.actions, catalog).join("."));
  if (view.line) q.set("line", view.line);
  if (view.game != null) q.set("game", String(view.game));
  if (view.section) q.set("why", view.section);
  const body = q.toString();
  return `#${body}&check=${checksum(body)}`;
}

function readSteps(tokens: string[], series: SeriesState): Action[] {
  if (tokens.length > DRAFT_ORDER.length) throw new Error("Too many draft steps");
  const actions = tokens.map((token): Action => {
    const [side, id, role] = token.split("-");
    const champion = series.pools ? (LEAGUE_NAMES.get(id) ?? id) : id;
    return role === undefined
      ? { kind: "ban", side: side as Side, champion }
      : { kind: "pick", side: side as Side, champion, role: role as Role };
  });
  assertDraft(actions, activeGame(series).firstPick, vault(series), catalogOf(series));
  return actions;
}

export function decodeLink(hash: string): Link {
  const q = new URLSearchParams(hash.slice(1));
  const [version, teamA, teamB] = (q.get("series") ?? "").split(".");
  if (!hash.startsWith("#") || version !== "1" || !teamA || !teamB) return { ok: false, code: "format", reason: "Unrecognized series link" };
  try {
    const names = { nameA: q.get("nameA") ?? undefined, nameB: q.get("nameB") ?? undefined };
    const seats = { firstSide: "blue", firstPick: "blue" } as const;
    let series = teamA === OWN_TEAMS[0].id && teamB === OWN_TEAMS[1].id
      ? createOwnSeries({ ...names, ...seats, pools: { teamA: readPools(q.get("poolA")), teamB: readPools(q.get("poolB")) }, earlier: q.getAll("earlier").map(readEarlier) })
      : createNewSeries({ teamA, teamB, ...seats, ...names });
    const readPins = (key: string) => q.getAll(key).map((value, i) => ({
      letter: lineLetter(i),
      actions: readSteps(value ? value.split(".") : [], series),
    }));
    const load = (value: string, finished: boolean) => {
      const [firstSide, firstPick, ...tokens] = value.split(".");
      series = setAssignment(series, { firstSide: firstSide as Side, firstPick: firstPick as Side });
      const winner = finished ? tokens.shift() : null;
      const game = { ...activeGame(series), actions: readSteps(tokens, series) };
      series = { ...series, game, pinnedLines: readPins(finished ? `pin${game.number}` : "pin") };
      if (finished) {
        if (winner !== "blue" && winner !== "red") throw new Error("Invalid game winner");
        series = lockGame(series, winner === "blue" ? game.blueTeam : game.redTeam);
      }
    };
    for (const value of q.getAll("played")) load(value, true);
    const draft = q.get("draft");
    if (draft !== null) load(draft, false);
    else if (series.game) throw new Error("Missing active game");
    else if (q.has("pin")) throw new Error("The series is over");
    const line = q.get("line");
    const game = q.has("game") ? Number(q.get("game")) : null;
    const section = q.get("why");
    if (line !== null) pinnedLine(series, line);
    if (game !== null && !series.finishedGames.some((g) => g.number === game)) throw new Error("Invalid reviewed game");
    if (section !== null && !/^[a-z]+$/.test(section)) throw new Error("Invalid evidence section");
    const view = { line, game, section };
    if (encodeLink(series, view) !== hash) return { ok: false, code: "corrupt", reason: "The series link is incomplete or has changed" };
    return { ok: true, series, ...view };
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    return { ok: false, code: "illegal", reason: error.message };
  }
}
