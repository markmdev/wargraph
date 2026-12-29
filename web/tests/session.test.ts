import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeLink, encodeLink } from "../src/link.ts";
import { applyAction, autoDraftGame, autoDraftRemaining, createNewSeries, lockGame, pinLine, restoreLine, STARTER_SERIES } from "../src/series.ts";
import { guardStore, openSession, resetSession, restoreBrowserSession, restoreSession, saveSession, SESSION_KEY, type SessionStore } from "../src/session.ts";
import { buildWorld } from "../src/warroom.ts";

function tab(raw: string | null = null) {
  const data = new Map<string, string>(raw === null ? [] : [[SESSION_KEY, raw]]);
  const store: SessionStore = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
  return { store, raw: () => data.get(SESSION_KEY) ?? null };
}

const refuses = (name: string) => () => {
  throw new DOMException("refused", name);
};

const world = buildWorld();
const custom = () => createNewSeries({ teamA: "verdant", teamB: "northgate", firstSide: "red", firstPick: "red" });

test("a tab restores a custom game, non-default first pick, partial prefix, pins and selection together", () => {
  const { store, raw } = tab();
  const s = openSession(custom());
  s.series = lockGame(autoDraftGame(s.series, world), s.series.teamB, { firstSide: "blue", firstPick: "red" });
  const champion = s.series.finishedGames[0].actions[0].champion;
  s.series = pinLine(applyAction(pinLine(s.series), champion));
  s.line = "B";
  saveSession(s, store);
  assert.equal(raw(), encodeLink(s.series, { line: "B" }));
  assert.deepEqual(restoreSession(store), s);
});

test("a locked line survives a reload before a winner is chosen", () => {
  const { store } = tab();
  const s = openSession(autoDraftRemaining(restoreLine(STARTER_SERIES, "B"), world));
  saveSession(s, store);
  const restored = restoreSession(store);
  assert.deepEqual(restored, s);
  const next = lockGame(restored.series, s.series.teamB);
  assert.equal(next.game?.number, 4);
  assert.equal(next.finishedGames[2].winner, "blue");
});

test("opening someone else's link or rejecting it never overwrites a saved game", () => {
  const { store, raw } = tab();
  const s = openSession(applyAction(custom(), "Ferro"));
  saveSession(s, store);
  const saved = raw();
  const link = encodeLink(STARTER_SERIES, { line: "B" });
  const read = decodeLink(link);
  assert.ok(read.ok);
  assert.deepEqual(read.series, STARTER_SERIES);
  assert.equal(decodeLink(link.slice(0, -3)).ok, false);
  assert.deepEqual(restoreSession(store), s);
  assert.equal(raw(), saved);
});

test("malformed or illegal saved data is discarded whole with no partial locks", () => {
  for (const data of ["", "{not json", "[]", "null", "7", '{"v":1}', encodeLink(STARTER_SERIES).replace("red-Rune-MID", "red-Corvid-MID")]) {
    const { store, raw } = tab(data);
    assert.deepEqual(restoreSession(store), openSession());
    assert.equal(raw(), null);
  }
});

test("reset clears the tab and any previous pin selection", () => {
  const { store: backing, raw } = tab();
  const store = guardStore(() => backing);
  const s = openSession(pinLine(custom()));
  s.line = "A";
  saveSession(s, store);
  assert.equal(resetSession(s, store), null);
  assert.equal(raw(), null);
  assert.deepEqual(s, openSession());
  assert.deepEqual(restoreSession(store), s);
});

test("a blocked tab still holds the draft in memory and reports a refused write or reset", () => {
  const store = guardStore(refuses("SecurityError"));
  const s = restoreSession(store);
  assert.equal(store.failure, null);
  s.series = applyAction(STARTER_SERIES, "Harrow");
  saveSession(s, store);
  assert.equal(store.failure, "blocked");
  assert.equal(s.series.game?.actions.at(-1)?.champion, "Harrow");
  assert.equal(resetSession(s, store), "blocked");
  assert.deepEqual(s, openSession());
});

test("a quota error leaves the previous saved copy intact and retry saves the current draft", () => {
  const { store: backing, raw } = tab();
  let room = true;
  const store = guardStore(() => ({ ...backing, setItem: (k, v) => (room ? backing.setItem(k, v) : refuses("QuotaExceededError")()) }));
  const s = openSession(custom());
  saveSession(s, store);
  const kept = raw();
  room = false;
  s.series = applyAction(s.series, "Gloam");
  saveSession(s, store);
  assert.equal(store.failure, "full");
  assert.equal(raw(), kept);
  assert.notDeepEqual(restoreSession(store), s);
  room = true;
  saveSession(s, store);
  assert.equal(store.failure, null);
  assert.deepEqual(restoreSession(store), s);
});

test("a reset refused by storage is visible because a reload brings the old draft back", () => {
  const { store: backing, raw } = tab();
  let blocked = false;
  const store = guardStore(() => (blocked ? refuses("SecurityError")() : backing));
  const s = openSession(custom());
  saveSession(s, store);
  const saved = raw();
  blocked = true;
  assert.equal(resetSession(s, store), "blocked");
  assert.equal(raw(), saved);
  blocked = false;
  assert.deepEqual(restoreSession(store), openSession(custom()));
  assert.equal(resetSession(s, store), null);
  assert.equal(raw(), null);
});

test("reading a valid or empty tab writes nothing even with read-only storage", () => {
  for (const data of [null, encodeLink(custom())]) {
    const { store: backing, raw } = tab(data);
    const store = guardStore(() => ({ ...backing, setItem: refuses("SecurityError"), removeItem: refuses("SecurityError") }));
    assert.deepEqual(restoreSession(store), data ? openSession(custom()) : openSession());
    assert.equal(store.failure, null);
    assert.equal(raw(), data);
  }
});

test("only storage refusals are absorbed, programming errors surface", () => {
  const store = guardStore(() => {
    throw new TypeError("not a storage problem");
  });
  assert.throws(() => store.getItem(SESSION_KEY), TypeError);
  assert.throws(() => saveSession(openSession(), store), TypeError);
});

test("a named series retains locked pins through tab restore, including an empty comparison", () => {
  const { store } = tab();
  const named = createNewSeries({ teamA: "verdant", teamB: "northgate", firstSide: "red", firstPick: "red", nameA: "  Comets ", nameB: "Stars" });
  const game = pinLine(autoDraftGame(pinLine(named), world));
  saveSession(openSession(lockGame(game, named.teamA)), store);
  const restored = restoreSession(store).series;
  assert.deepEqual([restored.nameA, restored.nameB], ["Comets", "Stars"]);
  assert.deepEqual(restored.finishedGames[0].pinnedLines, game.pinnedLines);
});

test("a tab written before labels and archived pins still opens", () => {
  const { store } = tab("#series=1.verdant.northgate&draft=red.red&check=1owq2pc");
  assert.deepEqual(restoreSession(store), openSession(custom()));
});

test("old tab drafts migrate once, without overwriting a newer browser draft or losing a refused write", () => {
  const legacy = tab(encodeLink(custom()));
  const browser = tab();
  const failed = guardStore(refuses("QuotaExceededError"));
  assert.deepEqual(restoreBrowserSession(failed, legacy.store), openSession(custom()));
  assert.equal(legacy.raw(), encodeLink(custom()));
  const store = guardStore(() => browser.store);
  assert.deepEqual(restoreBrowserSession(store, legacy.store), openSession(custom()));
  assert.equal(browser.raw(), encodeLink(custom()));
  assert.equal(legacy.raw(), null);
  const stale = tab(encodeLink(STARTER_SERIES));
  assert.deepEqual(restoreBrowserSession(store, stale.store), openSession(custom()));
  assert.equal(stale.raw(), null);
});
