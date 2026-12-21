import type { Role } from "./champions.ts";
import { assertDraft, DRAFT_ORDER, type Action, type Side } from "./fearless.ts";
import { activeGame, vault, type CurrentGame, type SeriesState } from "./scenario.ts";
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

function steps(actions: readonly Action[]): string[] {
  return actions.map((a) => a.kind === "pick" ? `${a.side}-${a.champion}-${a.role}` : `${a.side}-${a.champion}`);
}

export function encodeLink(series: SeriesState, view: LinkView = {}): string {
  const q = new URLSearchParams({ series: `1.${series.teamA}.${series.teamB}` });
  if (series.nameA) q.set("nameA", series.nameA);
  if (series.nameB) q.set("nameB", series.nameB);
  const assignment = (g: CurrentGame) => [g.blueTeam === series.teamA ? "blue" : "red", g.firstPick];
  for (const g of series.finishedGames) {
    q.append("played", [...assignment(g), g.winner, ...steps(g.actions)].join("."));
    for (const line of g.pinnedLines ?? []) q.append(`pin${g.number}`, steps(line.actions).join("."));
  }
  if (series.game) q.set("draft", [...assignment(series.game), ...steps(series.game.actions)].join("."));
  for (const line of series.pinnedLines) q.append("pin", steps(line.actions).join("."));
  if (view.line) q.set("line", view.line);
  if (view.game != null) q.set("game", String(view.game));
  if (view.section) q.set("why", view.section);
  const body = q.toString();
  return `#${body}&check=${checksum(body)}`;
}

function readSteps(tokens: string[], series: SeriesState): Action[] {
  if (tokens.length > DRAFT_ORDER.length) throw new Error("Too many draft steps");
  const actions = tokens.map((token): Action => {
    const [side, champion, role] = token.split("-");
    return role === undefined
      ? { kind: "ban", side: side as Side, champion }
      : { kind: "pick", side: side as Side, champion, role: role as Role };
  });
  assertDraft(actions, activeGame(series).firstPick, vault(series));
  return actions;
}

export function decodeLink(hash: string): Link {
  const q = new URLSearchParams(hash.slice(1));
  const [version, teamA, teamB] = (q.get("series") ?? "").split(".");
  if (!hash.startsWith("#") || version !== "1" || !teamA || !teamB) return { ok: false, code: "format", reason: "Unrecognized series link" };
  try {
    let series = createNewSeries({
      teamA, teamB, firstSide: "blue", firstPick: "blue",
      nameA: q.get("nameA") ?? undefined, nameB: q.get("nameB") ?? undefined,
    });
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
