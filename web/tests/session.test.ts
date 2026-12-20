import assert from "node:assert/strict";
import { test } from "node:test";
import { SCENARIOS } from "../src/scenario.ts";
import { guardStore, isLocked, isPristine, lockCurrent, openSession, resetSession, restoreSession, saveSession, selectBranch, selectedBranch, SESSION_KEY, switchScenario, type Session, type SessionStore } from "../src/session.ts";

const view = (s: Session) => `${s.scenario}${selectedBranch(s)}${isLocked(s) ? "L" : ""}`;

test("a lock belongs to one line: picking another branch never inherits it", () => {
  const s = openSession(SCENARIOS);
  selectBranch(s, "b");
  lockCurrent(s);
  assert.equal(view(s), "g3bL");
  selectBranch(s, "a");
  assert.equal(view(s), "g3a");
  selectBranch(s, "b");
  assert.equal(view(s), "g3bL");
});

test("switching scenarios keeps each scenario's own selection and reopens a locked line", () => {
  const s = openSession(SCENARIOS);
  selectBranch(s, "b");
  lockCurrent(s);
  selectBranch(s, "a");
  assert.equal(view(s), "g3a");
  switchScenario(s, "g4");
  assert.equal(view(s), "g4a");
  selectBranch(s, "c");
  switchScenario(s, "g3");
  assert.equal(view(s), "g3bL");
  switchScenario(s, "g4");
  assert.equal(view(s), "g4c");
  selectBranch(s, "b");
  lockCurrent(s);
  selectBranch(s, "a");
  assert.equal(view(s), "g4a");
  switchScenario(s, "g3");
  assert.equal(view(s), "g3bL");
  switchScenario(s, "g4");
  assert.equal(view(s), "g4bL");
});

test("locking a second line in the same scenario moves the lock", () => {
  const s = openSession(SCENARIOS);
  lockCurrent(s);
  selectBranch(s, "b");
  lockCurrent(s);
  selectBranch(s, "a");
  assert.equal(view(s), "g3a");
});

function tab(raw: string | null = null) {
  const data = new Map<string, string>(raw === null ? [] : [[SESSION_KEY, raw]]);
  const store: SessionStore = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
  return { store, raw: () => data.get(SESSION_KEY) ?? null };
}

const anyLine = () => true;
const snapshot = (s: Session) => ({ scenario: s.scenario, selected: Object.fromEntries(s.selected), locked: Object.fromEntries(s.locked) });
const payload = (x: object) => JSON.stringify({ v: 1, scenario: "g3", selected: {}, locked: {}, ...x });

test("a reload restores the locked Game 3 line, the open game and the Game 4 choice", () => {
  const { store } = tab();
  const s = restoreSession(SCENARIOS, store, anyLine);
  assert.ok(isPristine(s));
  selectBranch(s, "b");
  lockCurrent(s);
  switchScenario(s, "g4");
  selectBranch(s, "b");
  saveSession(s, store);
  const reloaded = restoreSession(SCENARIOS, store, anyLine);
  assert.deepEqual(snapshot(reloaded), snapshot(s));
  assert.equal(view(reloaded), "g4b");
  assert.equal(reloaded.locked.get("g3"), "b");
  lockCurrent(reloaded);
  saveSession(reloaded, store);
  assert.equal(view(restoreSession(SCENARIOS, store, anyLine)), "g4bL");
});

test("a saved session that is not ours is discarded instead of trusted", () => {
  for (const raw of ["{not json", "[]", "null", "7", JSON.stringify({ v: 2, scenario: "g4", selected: { g3: "b" }, locked: { g3: "b" } }), JSON.stringify({ v: 1, scenario: "g4", selected: [], locked: {} }), JSON.stringify({ v: 1, selected: {}, locked: "b" })]) {
    const { store, raw: saved } = tab(raw);
    assert.ok(isPristine(restoreSession(SCENARIOS, store, anyLine)), raw);
    assert.equal(saved(), null, raw);
  }
});

test("unknown branches and scenarios in a saved session fall back to the defaults", () => {
  const { store, raw } = tab(payload({ scenario: "g9", selected: { g3: "z", g4: "b", g9: "a" }, locked: { g9: "a" } }));
  const s = restoreSession(SCENARIOS, store, anyLine);
  assert.deepEqual(snapshot(s), { scenario: "g3", selected: { g3: "a", g4: "b" }, locked: {} });
  assert.deepEqual(JSON.parse(raw()!), { v: 1, ...snapshot(s) });
});

test("a saved lock the engine no longer accepts is dropped with everything built on it", () => {
  const asked: string[] = [];
  const { store } = tab(payload({ scenario: "g4", selected: { g3: "c", g4: "b" }, locked: { g3: "c", g4: "b" } }));
  const s = restoreSession(SCENARIOS, store, (_, scenario, branch) => {
    asked.push(scenario + branch);
    return branch !== "c";
  });
  assert.deepEqual(asked, ["g3c"]);
  assert.deepEqual(snapshot(s), { scenario: "g4", selected: { g3: "c", g4: "a" }, locked: {} });
  const forged = tab(payload({ selected: { g3: "b", g4: "c" }, locked: { g3: "b", g4: "zz" } }));
  assert.deepEqual(snapshot(restoreSession(SCENARIOS, forged.store, anyLine)), { scenario: "g3", selected: { g3: "b", g4: "c" }, locked: { g3: "b" } });
});

test("a restored Game 4 lock is checked against the Game 3 line it was built on", () => {
  const { store } = tab(payload({ selected: { g3: "b", g4: "b" }, locked: { g3: "b", g4: "b" } }));
  const seen: string[] = [];
  restoreSession(SCENARIOS, store, (s, scenario, branch) => {
    seen.push(`${scenario}${branch} after ${s.locked.get("g3") ?? "nothing"}`);
    return true;
  });
  assert.deepEqual(seen, ["g3b after nothing", "g4b after b"]);
});

test("re-locking a different Game 3 line clears the Game 4 lock and the Game 4 selection every time", () => {
  for (const [first, second] of [["b", "a"], ["a", "b"]]) {
    const s = openSession(SCENARIOS);
    selectBranch(s, first);
    assert.deepEqual(lockCurrent(s), []);
    switchScenario(s, "g4");
    selectBranch(s, "b");
    assert.deepEqual(lockCurrent(s), []);
    switchScenario(s, "g3");
    assert.deepEqual(lockCurrent(s), [], "the same line again changes nothing");
    assert.equal(s.locked.get("g4"), "b");
    selectBranch(s, second);
    assert.deepEqual(lockCurrent(s), ["g4"]);
    assert.deepEqual(snapshot(s), { scenario: "g3", selected: { g3: second, g4: "a" }, locked: { g3: second } });
  }
});

test("a first Game 3 lock also clears a Game 4 line that was only picked on the default preview", () => {
  const s = openSession(SCENARIOS);
  switchScenario(s, "g4");
  selectBranch(s, "c");
  switchScenario(s, "g3");
  assert.deepEqual(lockCurrent(s), ["g4"]);
  assert.equal(s.selected.get("g4"), "a");
  const clean = openSession(SCENARIOS);
  assert.deepEqual(lockCurrent(clean), []);
});

test("Reset returns the series to its opening state and forgets the saved copy", () => {
  const { store: backing, raw } = tab();
  const store = guardStore(() => backing);
  const s = restoreSession(SCENARIOS, store, anyLine);
  selectBranch(s, "b");
  lockCurrent(s);
  switchScenario(s, "g4");
  selectBranch(s, "b");
  lockCurrent(s);
  saveSession(s, store);
  assert.notEqual(raw(), null);
  assert.equal(resetSession(s, store), null);
  assert.ok(isPristine(s));
  assert.equal(raw(), null);
  assert.ok(isPristine(restoreSession(SCENARIOS, store, anyLine)));
});

const refuses = (name: string) => () => {
  throw new DOMException("refused", name);
};

test("a tab whose storage is blocked still holds the draft in memory and says it is not saved", () => {
  const store = guardStore(refuses("SecurityError"));
  const s = restoreSession(SCENARIOS, store, anyLine);
  assert.ok(isPristine(s));
  assert.equal(store.failure, null, "nothing was written yet, so nothing is unsaved");
  selectBranch(s, "b");
  lockCurrent(s);
  saveSession(s, store);
  assert.equal(view(s), "g3bL");
  assert.equal(store.failure, "blocked");
  assert.equal(resetSession(s, store), "blocked");
  assert.ok(isPristine(s));
  assert.ok(isPristine(restoreSession(SCENARIOS, store, anyLine)));
});

test("a write that fails after a good read keeps the lock on screen and reports the tab as full", () => {
  const { store: backing, raw } = tab();
  let room = true;
  const store = guardStore(() => ({ ...backing, setItem: (k, v) => (room ? backing.setItem(k, v) : refuses("QuotaExceededError")()) }));
  const s = restoreSession(SCENARIOS, store, anyLine);
  selectBranch(s, "b");
  saveSession(s, store);
  assert.equal(store.failure, null);
  const kept = raw();
  room = false;
  lockCurrent(s);
  saveSession(s, store);
  assert.equal(view(s), "g3bL");
  assert.equal(store.failure, "full");
  assert.equal(raw(), kept, "the older copy is still what a reload would read");
  room = true;
  saveSession(s, store);
  assert.equal(store.failure, null);
  assert.equal(view(restoreSession(SCENARIOS, store, anyLine)), "g3bL");
});

test("a Reset that storage refuses reports it, because a reload brings the old lock back", () => {
  const { store: backing, raw } = tab();
  let blocked = false;
  const store = guardStore(() => (blocked ? refuses("SecurityError")() : backing));
  const s = restoreSession(SCENARIOS, store, anyLine);
  selectBranch(s, "b");
  lockCurrent(s);
  saveSession(s, store);
  const saved = raw();
  blocked = true;
  assert.equal(resetSession(s, store), "blocked", "Reset must say the saved copy was not cleared");
  assert.ok(isPristine(s));
  assert.equal(store.failure, "blocked");
  assert.equal(raw(), saved);
  blocked = false;
  const reloaded = restoreSession(SCENARIOS, guardStore(() => backing), anyLine);
  assert.equal(view(reloaded), "g3bL", "the reload brings back the lock Reset could not clear");
  assert.equal(resetSession(reloaded, store), null);
  assert.equal(store.failure, null);
  assert.ok(isPristine(restoreSession(SCENARIOS, store, anyLine)));
});

test("reading a blocked or empty tab writes nothing, so a fresh draft carries no warning", () => {
  const blocked = guardStore(refuses("SecurityError"));
  assert.ok(isPristine(restoreSession(SCENARIOS, blocked, anyLine)));
  assert.equal(blocked.failure, null);
  let writes = 0;
  const { store: backing } = tab();
  const counting = guardStore(() => ({ ...backing, setItem: (k, v) => void (writes++, backing.setItem(k, v)), removeItem: (k) => void (writes++, backing.removeItem(k)) }));
  assert.ok(isPristine(restoreSession(SCENARIOS, counting, anyLine)));
  assert.equal(writes, 0);
});

test("reloading a valid saved draft writes nothing, so a tab that refuses writes still shows it as saved", () => {
  const { store: backing, raw } = tab();
  const s = openSession(SCENARIOS);
  selectBranch(s, "b");
  lockCurrent(s);
  switchScenario(s, "g4");
  selectBranch(s, "b");
  lockCurrent(s);
  saveSession(s, backing);
  const saved = raw();
  let writes = 0;
  const counting = guardStore(() => ({ ...backing, setItem: (k, v) => void (writes++, backing.setItem(k, v)), removeItem: (k) => void (writes++, backing.removeItem(k)) }));
  assert.deepEqual(snapshot(restoreSession(SCENARIOS, counting, anyLine)), snapshot(s));
  assert.equal(writes, 0);
  assert.equal(raw(), saved);
  const readOnly = guardStore(() => ({ ...backing, setItem: refuses("SecurityError") }));
  assert.equal(view(restoreSession(SCENARIOS, readOnly, anyLine)), "g4bL");
  assert.equal(readOnly.failure, null, "nothing needed saving, so nothing is unsaved");
  const repaired = tab(payload({ selected: { g3: "z", g4: "b" } }));
  const repairing = guardStore(() => ({ ...repaired.store, setItem: (k, v) => void (writes++, repaired.store.setItem(k, v)) }));
  restoreSession(SCENARIOS, repairing, anyLine);
  assert.equal(writes, 1, "a record that had to be repaired is still saved back");
  assert.deepEqual(JSON.parse(repaired.raw()!).selected, { g3: "a", g4: "b" });
});

test("only storage refusals are absorbed; a programming error still surfaces", () => {
  const store = guardStore(() => {
    throw new TypeError("not a storage problem");
  });
  assert.throws(() => store.getItem(SESSION_KEY), TypeError);
  assert.throws(() => saveSession(openSession(SCENARIOS), store), TypeError);
});
