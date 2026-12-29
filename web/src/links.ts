import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";
import { LEAGUE } from "./league.ts";
import type { Action } from "./fearless.ts";
import type { Role } from "./champions.ts";
import {
  addEarlier,
  blankPlayer,
  current,
  done,
  finish,
  newGame,
  newSeries,
  parseSeries,
  type Series,
} from "./series.ts";

export function checksum(text: string) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
}
export function encode(s: Series) {
  const bytes = deflateSync(strToU8(JSON.stringify(s)));
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  const body = "series=2." + btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  return "#" + body + "&check=" + checksum(body);
}
function legacy(q: URLSearchParams) {
  if (q.get("series") !== "1.yours.theirs") throw Error("Unsupported series");
  const byId = new Map(LEAGUE.champions.map((c) => [c.id, c.name]));
  const list = (text: string) => (text ? text.split("-").map((id) => byId.get(id) ?? id) : []);
  const team = (key: string, name: string) => ({
    name: q.get("name" + key) || name,
    players: (q.get("pool" + key) ?? "").split(".").map((p) => ({ ...blankPlayer(), regulars: list(p) })),
  });
  const s = newSeries(team("A", "Your team"), team("B", "Opponent"), 5);
  const side = (text: string) => {
    if (text !== "blue" && text !== "red") throw Error("Invalid side");
    return text;
  };
  for (const text of q.getAll("earlier")) {
    const [a, w, p, r] = text.split(".");
    addEarlier(s, [list(p), list(r)], side(w) === side(a) ? 0 : 1, a === "blue" ? 0 : 1);
  }
  const action = (text: string): Action => {
    const [who, id, r] = text.split("-");
    return {
      side: side(who),
      champion: byId.get(id) ?? id,
      kind: r ? "pick" : "ban",
      ...(r ? { role: r as Role } : {}),
    };
  };
  const load = (text: string, finished: boolean) => {
    if (done(s)) throw Error("Series over");
    const [a, first, ...tokens] = text.split(".");
    const g = newGame(current(s).number, side(a) === "blue" ? "0" : "1", side(first));
    s.games[g.number - 1] = g;
    const winner = finished ? side(tokens.shift()!) : null;
    g.actions = tokens.map(action);
    g.drafts = q.getAll(finished ? "pin" + g.number : "pin").map((d) => (d ? d.split(".").map(action) : []));
    if (winner) finish(s, winner);
  };
  for (const v of q.getAll("played")) load(v, true);
  if (q.has("draft")) load(q.get("draft")!, false);
  else if (!done(s)) throw Error("No draft");
  return parseSeries(s);
}
export function decode(hash: string): Series {
  const [body, check, ...rest] = hash.slice(1).split("&check=");
  if (!hash.startsWith("#series=") || rest.length || checksum(body) !== check || body.length > 200000)
    throw Error("Invalid link");
  if (body.startsWith("series=1.")) return legacy(new URLSearchParams(body));
  if (!body.startsWith("series=2.")) throw Error("Unknown version");
  const data = atob(body.slice(9).replaceAll("-", "+").replaceAll("_", "/"));
  const json = inflateSync(
    Uint8Array.from(data, (c) => c.charCodeAt(0)),
    { out: new Uint8Array(512 * 1024) },
  );
  return parseSeries(JSON.parse(strFromU8(json)));
}
