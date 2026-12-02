import assert from "node:assert/strict";
import { test } from "node:test";
import { SCENARIOS } from "../src/scenario.ts";
import { isLocked, lockCurrent, openSession, selectBranch, selectedBranch, switchScenario } from "../src/session.ts";

const view = (s: ReturnType<typeof openSession>) => `${s.scenario}${selectedBranch(s)}${isLocked(s) ? "L" : ""}`;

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
