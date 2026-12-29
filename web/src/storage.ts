import { decode } from "./links.ts";
import { parseSeries, type Series } from "./series.ts";

export type Saved = {
  id: string;
  series: Series;
  updated: number;
  remote?: { id: string; version: string; space: string };
};
export function item(series: Series): Saved {
  return { series, updated: Date.now(), id: crypto.randomUUID() };
}
const prefix = "wargraph.plan.";
const legacyKey = "wargraph.session.v2";
export function write(saved: Saved) {
  try {
    localStorage.setItem(prefix + saved.id, JSON.stringify(saved));
    return true;
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
    return false;
  }
}
export function remove(id: string) {
  try {
    localStorage.removeItem(prefix + id);
    return true;
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
    return false;
  }
}
export function restore() {
  const list: Saved[] = [];
  let warning = "";
  try {
    for (const key of Object.keys(localStorage).filter((k) => k.startsWith(prefix))) {
      try {
        const { series, updated, remote } = JSON.parse(localStorage.getItem(key)!);
        list.push({ id: key.slice(prefix.length), series: parseSeries(series), updated, remote });
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        warning = "A saved series couldn’t be opened. It’s still on this device.";
      }
    }
    const seen = new Set<string>();
    for (const store of [localStorage, sessionStorage]) {
      const hash = store.getItem(legacyKey);
      if (!hash?.startsWith("#series=1.yours.theirs")) continue;
      if (seen.has(hash)) {
        store.removeItem(legacyKey);
        continue;
      }
      const saved = item(decode(hash));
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
  return { list: list.sort((a, b) => b.updated - a.updated), warning };
}
