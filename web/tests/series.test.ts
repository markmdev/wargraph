import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDossier } from "../src/dossier.ts";
import { checkSeries, locksBefore, picksOf } from "../src/fearless.ts";
import { US } from "../src/history.ts";
import { compete } from "../src/planners.ts";
import { SCENARIOS } from "../src/scenario.ts";
import { carryBanner, continueSeries, resolveScenario } from "../src/series.ts";
import { lockCurrent, openSession, selectBranch, switchScenario } from "../src/session.ts";
import { buildWorld, evaluateBranch, openRoom } from "../src/warroom.ts";

const world = buildWorld();
const [S3, S4] = SCENARIOS;
const branch = (id: string) => S3.branches.find((b) => b.id === id)!;
const usPicksInGame3 = (s: typeof S4) => {
  const g3 = s.prior.find((g) => g.number === 3)!;
  return picksOf(g3.actions).filter((a) => (a.side === "blue" ? g3.blueTeam : g3.redTeam) === US).map((a) => a.champion);
};

test("locking Game 3 Branch B carries its champions into Game 4's Fearless vault instead of line A's", () => {
  const fromA = continueSeries(world, S3, branch("a"), S4);
  const fromB = continueSeries(world, S3, branch("b"), S4);
  assert.ok(["Harrow", "Strafe"].every((n) => usPicksInGame3(fromA).includes(n)));
  assert.ok(["Ironvale", "Kite"].every((n) => usPicksInGame3(fromB).includes(n)));
  const locksA = locksBefore(fromA.prior, 4);
  const locksB = locksBefore(fromB.prior, 4);
  assert.equal(locksA.size, 30);
  assert.equal(locksB.size, 30);
  assert.notDeepEqual([...locksA].sort(), [...locksB].sort());
  assert.ok(locksB.has("Ironvale") && locksB.has("Kite") && !locksA.has("Ironvale"));
});

test("a carried-forward Game 4 recalculates its opening, branches and pools so every line stays legal", () => {
  for (const id of ["a", "b"]) {
    const s4 = continueSeries(world, S3, branch(id), S4);
    const room = openRoom(world, s4);
    const g4 = { number: 4, firstPick: s4.game.firstPick, blueTeam: s4.game.blueTeam, redTeam: s4.game.redTeam, winner: null, actions: s4.game.actions };
    assert.equal(checkSeries([...s4.prior, g4], 5).legal, true, id);
    for (const b of s4.branches) {
      assert.ok(b.now.every(([n]) => !room.locks.has(n)), `${id}/${b.id} plans a locked champion`);
      assert.equal(evaluateBranch(room, b).projection.verdict.legal, true, `${id}/${b.id}`);
    }
    assert.ok(!room.locks.has(s4.ban));
  }
  const roomA = openRoom(world, continueSeries(world, S3, branch("a"), S4));
  const roomB = openRoom(world, continueSeries(world, S3, branch("b"), S4));
  const poolsA = JSON.stringify(evaluateBranch(roomA, roomA.scenario.branches[0]).pools);
  const poolsB = JSON.stringify(evaluateBranch(roomB, roomB.scenario.branches[0]).pools);
  assert.notEqual(poolsA, poolsB);
});

test("Game 4 says whether it continues a locked Game 3 line or is the default preview", () => {
  const s = openSession(SCENARIOS);
  switchScenario(s, "g4");
  const preview = resolveScenario(world, SCENARIOS, s, "g4");
  assert.equal(carryBanner(preview, SCENARIOS), "Default Game 4 preview · lock a Game 3 line to carry it forward");
  switchScenario(s, "g3");
  selectBranch(s, "b");
  lockCurrent(s);
  const carried = resolveScenario(world, SCENARIOS, s, "g4");
  assert.equal(carryBanner(carried, SCENARIOS), "Continuing from locked Game 3 · Scaling front line");
  assert.equal(carryBanner(resolveScenario(world, SCENARIOS, s, "g3"), SCENARIOS), null);
});

test("re-locking Game 3 on another line drops the Game 4 lock built on the old line", () => {
  const s = openSession(SCENARIOS);
  selectBranch(s, "b");
  lockCurrent(s);
  switchScenario(s, "g4");
  selectBranch(s, "b");
  lockCurrent(s);
  switchScenario(s, "g3");
  lockCurrent(s);
  assert.equal(s.locked.get("g4"), "b", "locking the same Game 3 line again keeps Game 4");
  selectBranch(s, "a");
  lockCurrent(s);
  assert.equal(s.locked.has("g4"), false);
});

test("the dossier labels the locked line, the previewed line and the referee alternative separately", () => {
  const room = openRoom(world, S3);
  const [a, b, c] = S3.branches.map((x) => evaluateBranch(room, x));
  const judged = compete(room, b.projection.line);
  const doc = buildDossier(room, b, [a, c], judged, a).body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  assert.match(doc, /Your selected line · preview, not locked Branch B · Scaling front line/);
  assert.match(doc, /Locked Game 3 line Branch A · Early tempo jungle/);
  assert.match(doc, /Referee alternative: /);
  const same = buildDossier(room, a, [b, c], compete(room, a.projection.line), a).body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  assert.match(same, /Your selected line · locked Branch A/);
  assert.ok(!/Locked Game 3 line/.test(same));
  assert.ok(!/historical/i.test(doc) && /simulated cohort/i.test(same));
});
