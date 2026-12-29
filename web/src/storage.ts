import { decode } from "./links.ts";
import { parseSeries, teamSchema, type Team, type Series } from "./series.ts";

export type Membership = { id: string; name: string; secret: string };
export type Remote = { id: string; version: string; space: string; dirty?: boolean };
export type Saved = {
  id: string;
  series: Series;
  updated: number;
  remote?: Remote;
  independentRoster?: boolean;
};
export function item(series: Series, independentRoster = false): Saved {
  return { series, updated: Date.now(), id: crypto.randomUUID(), independentRoster };
}
const prefix = "wargraph.plan.";
const legacyKey = "wargraph.session.v2";
const teamKey = "wargraph.roster";
const spacePrefix = "wargraph.space.";
const oldSpaceKey = "wargraph.space";

export const write = (saved: Saved) => store(prefix + saved.id, saved);
export const remove = (id: string) => discard(prefix + id);
export const saveTeam = (team: Team) => store(teamKey, team);
export function remember(room: Membership) {
  const { id, name, secret } = room;
  if (!store(spacePrefix + id, { id, name, secret, used: Date.now() })) return false;
  try {
    if (localStorage.getItem(oldSpaceKey) === secret) discard(oldSpaceKey);
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
  }
  return true;
}
export const forget = (id: string) => discard(spacePrefix + id);
function store(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
    return false;
  }
}
function discard(key: string) {
  try {
    localStorage.removeItem(key);
    return true;
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
    return false;
  }
}
export function restore() {
  const list: Saved[] = [];
  let warning = "";
  let team: Team | undefined,
    legacySpace: string | null = null;
  const rooms: (Membership & { used: number })[] = [];
  try {
    for (const key of Object.keys(localStorage).filter((k) => k.startsWith(prefix))) {
      try {
        const { series, updated, remote, independentRoster } = JSON.parse(localStorage.getItem(key)!);
        list.push({
          id: key.slice(prefix.length),
          series: parseSeries(series),
          updated,
          remote,
          independentRoster: independentRoster === true,
        });
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        warning = "A saved series couldn’t be opened. It’s still on this device.";
      }
    }
    legacySpace = localStorage.getItem(oldSpaceKey);
    for (const key of Object.keys(localStorage).filter((k) => k.startsWith(spacePrefix))) {
      try {
        const room = JSON.parse(localStorage.getItem(key)!);
        if (
          room.id !== key.slice(spacePrefix.length) ||
          typeof room.name !== "string" ||
          !room.secret?.match(/^[0-9a-f]{64}$/)
        )
          throw Error("Invalid space");
        rooms.push(room);
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        warning = "A saved team link couldn’t be opened.";
      }
    }
    const roster = localStorage.getItem(teamKey);
    if (roster) team = teamSchema.parse(JSON.parse(roster));
    const seen = new Set<string>();
    for (const store of [localStorage, sessionStorage]) {
      const hash = store.getItem(legacyKey);
      if (!hash?.startsWith("#series=1.yours.theirs")) continue;
      if (seen.has(hash)) {
        store.removeItem(legacyKey);
        continue;
      }
      const saved = item(decode(hash), true);
      list.push(saved);
      if (write(saved)) {
        seen.add(hash);
        store.removeItem(legacyKey);
      } else warning = "Copy a link to keep your previous series.";
    }
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    warning = "Couldn’t load all your saved series. Check browser storage.";
  }
  return {
    list: list.sort((a, b) => b.updated - a.updated),
    team,
    rooms: rooms.sort((a, b) => b.used - a.used),
    legacySpace,
    warning,
  };
}
