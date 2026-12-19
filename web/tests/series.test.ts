import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDossier } from "../src/dossier.ts";
import { checkSeries, locksBefore, picksOf } from "../src/fearless.ts";
import { THEM, US } from "../src/history.ts";
import { compete } from "../src/planners.ts";
import { SCENARIOS } from "../src/scenario.ts";
import { carryBanner, continueSeries, lockableIn, resolveScenario } from "../src/series.ts";
import { lockCurrent, openSession, restoreSession, saveSession, selectBranch, selectedBranch, SESSION_KEY, switchScenario, type Session, type SessionStore } from "../src/session.ts";
import { alternativeTo, buildWorld, costSentences, evaluateBranch, lineCost, openRoom } from "../src/warroom.ts";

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

function tab(raw: string | null = null): SessionStore {
  const data = new Map<string, string>(raw === null ? [] : [[SESSION_KEY, raw]]);
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

const lockable = lockableIn(world, SCENARIOS);
const reload = (s: Session) => {
  const store = tab();
  saveSession(s, store);
  return restoreSession(SCENARIOS, store, lockable);
};

function dossierOf(s: Session): string {
  const scenario = resolveScenario(world, SCENARIOS, s, s.scenario);
  const room = openRoom(world, scenario);
  const evals = scenario.branches.map((b) => evaluateBranch(room, b));
  const chosen = evals.find((e) => e.branch.id === selectedBranch(s))!;
  const locked = evals.find((e) => e.branch.id === s.locked.get(s.scenario)) ?? null;
  return buildDossier(room, chosen, evals.filter((e) => e !== chosen), compete(room, chosen.projection.line), locked).document;
}

const plain = (html: string) => html.replace(/<style>[^]*?<\/style>/, " ").replace(/<[^>]+>/g, " ").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/\s+/g, " ");

function play(steps: readonly (readonly [string, string, boolean])[]): Session {
  const s = openSession(SCENARIOS);
  for (const [scenario, branch, lock] of steps) {
    switchScenario(s, scenario);
    selectBranch(s, branch);
    if (lock) lockCurrent(s);
  }
  return s;
}

test("the dossier after a reload is the dossier the coach locked, in Game 3 and in Game 4", () => {
  const live = play([["g3", "b", true], ["g4", "b", true]]);
  const reloaded = reload(live);
  assert.equal(reloaded.scenario, "g4");
  assert.equal(dossierOf(reloaded), dossierOf(live));
  assert.match(plain(dossierOf(reloaded)), /Continuing from locked Game 3 · Scaling front line/);
  assert.match(plain(dossierOf(reloaded)), /Your selected line · locked Branch B · Front line and peel/);
  assert.match(plain(dossierOf(reloaded)), /Fearless vault · 30 picks/);
  switchScenario(live, "g3");
  switchScenario(reloaded, "g3");
  assert.equal(dossierOf(reloaded), dossierOf(live));
  assert.match(plain(dossierOf(reloaded)), /Your selected line · locked Branch B · Scaling front line/);
  const untouched = play([["g4", "a", false]]);
  assert.notEqual(dossierOf(play([["g3", "b", true], ["g4", "a", false]])), dossierOf(untouched));
});

test("re-locking Game 3 gives the same Game 4 dossier as never having locked the old line, before and after a reload", () => {
  const relocked = play([["g3", "b", true], ["g4", "b", true], ["g3", "a", true], ["g4", "a", false]]);
  const direct = play([["g3", "a", true], ["g4", "a", false]]);
  assert.equal(relocked.locked.has("g4"), false);
  assert.equal(dossierOf(relocked), dossierOf(direct));
  assert.equal(dossierOf(reload(relocked)), dossierOf(direct));
  assert.match(plain(dossierOf(relocked)), /Continuing from locked Game 3 · Early tempo jungle/);
  assert.match(plain(dossierOf(relocked)), /Your selected line · preview, not locked/);
  const stale = play([["g3", "b", true], ["g4", "a", false]]);
  assert.notEqual(dossierOf(relocked), dossierOf(stale));
});

test("a saved lock on a line that needs a scrim never comes back as locked", () => {
  const forged = tab(JSON.stringify({ v: 1, scenario: "g4", selected: { g3: "c", g4: "b" }, locked: { g3: "c", g4: "b" } }));
  const s = restoreSession(SCENARIOS, forged, lockable);
  assert.equal(s.locked.size, 0);
  assert.equal(s.selected.get("g4"), "a");
  assert.equal(resolveScenario(world, SCENARIOS, s, "g4").basis, null);
  assert.equal(lockable(openSession(SCENARIOS), "g3", "b"), true);
  assert.equal(lockable(openSession(SCENARIOS), "g3", "c"), false);
});

test("Branch B's cost against Branch A is the engine's own next-game pool and opponent answer", () => {
  const room = openRoom(world, S3);
  const [a, b, c] = S3.branches.map((x) => evaluateBranch(room, x));
  assert.equal(alternativeTo([a, b, c], b, null), a);
  assert.equal(alternativeTo([a, b, c], a, null), b);
  assert.equal(alternativeTo([a, b, c], a, "a"), b);
  assert.equal(alternativeTo([a, b, c], c, "b"), b);
  assert.equal(alternativeTo([a, b, c], c, null), a);
  const cost = lineCost(room, b, a);
  const next = (e: typeof a, team: "us" | "them") => [...new Set(Object.values(e.pools.find((p) => !p.current)!.cells).flatMap((cell) => cell[team]))];
  assert.equal(cost.game, 4);
  assert.equal(cost.conditional, false);
  assert.deepEqual(cost.selected.usLeft, next(b, "us"));
  assert.deepEqual(cost.selected.themLeft, next(b, "them"));
  assert.deepEqual(cost.alternative.usLeft, next(a, "us"));
  assert.deepEqual(cost.alternative.themLeft, next(a, "them"));
  assert.deepEqual([cost.selected.usLeft.length, cost.alternative.usLeft.length, cost.selected.themLeft.length, cost.alternative.themLeft.length], [16, 16, 13, 16]);
  assert.deepEqual([...cost.selected.usSpent].sort(), ["Fenwick", "Halo", "Ironvale", "Kite"]);
  assert.deepEqual([...cost.alternative.usSpent].sort(), ["Cairn", "Harrow", "Strafe", "Tidebell"]);
  assert.deepEqual([...cost.selected.themLost].sort(), ["Halo", "Kite", "Sigil"]);
  assert.deepEqual(cost.alternative.themLost, []);
  assert.ok(cost.selected.usSpent.every((n) => b.projection.actions.some((x) => x.kind === "pick" && x.champion === n)));
  assert.ok(cost.selected.themLost.every((n) => b.projection.actions.some((x) => x.kind === "pick" && x.champion === n)));
  assert.deepEqual(cost.selected.reply, b.projection.response.slice(0, 3));
  assert.deepEqual(cost.alternative.reply, a.projection.response.slice(0, 3));
  assert.deepEqual(cost.selected.dragon, b.macro.bands![S3.game.us]);
  assert.deepEqual(cost.alternative.dragon, a.macro.bands![S3.game.us]);
  assert.deepEqual(costSentences(cost, "CV", "HF"), [
    "Today · CV first dragon 20–25% in similar simulated drafts, against 55–60% on A",
    "Game 4 · CV keeps 16 comfort picks (A: 16) · HF keeps 13 (A: 16)",
  ]);
  const refused = lineCost(room, c, a);
  assert.equal(refused.selected.dragon, null);
  assert.equal(costSentences(refused, "CV", "HF")[0], `Today · no first-dragon estimate · ${c.refusals[0]}`);
});

test("the dossier carries the B-against-A cost and Branch C's refusal reasons word for word", () => {
  const room = openRoom(world, S3);
  const [a, b, c] = S3.branches.map((x) => evaluateBranch(room, x));
  assert.deepEqual(c.refusals, ["Support champion played in jungle: 0–24 games, below the 50-game floor", `${US} has fewer than 10 games of Lantern in jungle`]);
  const built = buildDossier(room, b, [a, c], compete(room, b.projection.line), b);
  const doc = plain(built.document);
  assert.match(doc, /What Branch B costs · against Branch A /);
  assert.ok(doc.includes(`Today · ${US} first dragon 20–25% in similar simulated drafts, against 55–60% on A. Game 4 · ${US} keeps 16 comfort picks (A: 16) · ${THEM} keeps 13 (A: 16).`));
  assert.ok(doc.includes(`Game 4 · ${US} comfort picks 16 left · spends Ironvale, Fenwick, Kite, Halo 16 left · spends Cairn, Harrow, Strafe, Tidebell`));
  assert.ok(doc.includes(`Game 4 · ${THEM} comfort picks 13 left · loses Sigil, Kite, Halo 16 left`));
  assert.ok(doc.includes(`${US} first dragon by 14:00 20–25% 55–60%`));
  for (const reason of c.refusals) {
    assert.ok(doc.includes(`Branch C · Off-meta flex: ${reason}`), reason);
    assert.ok(built.refusals.includes(`Branch C · Off-meta flex: ${reason}`), reason);
  }
  const lockedA = plain(buildDossier(room, b, [a, c], compete(room, b.projection.line), a).document);
  assert.match(lockedA, /What Branch B costs · against Branch A, your locked line/);
  const onC = plain(buildDossier(room, c, [a, b], compete(room, c.projection.line), b).document);
  assert.match(onC, /What Branch C costs · against Branch B, your locked line/);
  assert.ok(onC.includes(`Today · no first-dragon estimate · ${c.refusals[0]}.`));
  assert.ok(onC.includes(`Withheld · needs a scrim: ${c.refusals.join("; ")}`));
  for (const reason of c.refusals) assert.ok(onC.includes(`Your line (C · Off-meta flex): ${reason}`), reason);
  assert.match(onC, /Status: Needs a scrim · off support/);
});
