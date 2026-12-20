import assert from "node:assert/strict";
import { test } from "node:test";
import { CHAMPIONS, ROLES, ROLE_LABEL } from "../src/champions.ts";
import { buildDossier, laterGameNote } from "../src/dossier.ts";
import { checkSeries, locksBefore, picksOf } from "../src/fearless.ts";
import { THEM, US } from "../src/history.ts";
import { SCENARIOS } from "../src/scenario.ts";
import { carryBanner, continueSeries, lockableIn, resolveScenario } from "../src/series.ts";
import { lockCurrent, openSession, restoreSession, saveSession, selectBranch, selectedBranch, SESSION_KEY, switchScenario, type Session, type SessionStore } from "../src/session.ts";
import { alternativeTo, buildWorld, evaluateBranch, lineCost, lineText, openRoom } from "../src/warroom.ts";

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

test("the dossier labels the locked line and the previewed line separately", () => {
  const room = openRoom(world, S3);
  const [a, b, c] = S3.branches.map((x) => evaluateBranch(room, x));
  const doc = buildDossier(room, b, [a, c], a).body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  assert.match(doc, /Your selected line · preview, not locked Branch B · Scaling front line/);
  assert.match(doc, /Locked Game 3 line Branch A · Early tempo jungle/);
  const same = buildDossier(room, a, [b, c], a).body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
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
  return buildDossier(room, chosen, evals.filter((e) => e !== chosen), locked).document;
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
  const next = (e: typeof a, team: "us" | "them") => [...new Set(Object.values(e.pools.next!.cells).flatMap((cell) => cell[team]))];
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
  assert.deepEqual([cost.selected.dragon, cost.alternative.dragon], [[20, 25], [55, 60]]);
  assert.equal(lineCost(room, c, a).selected.dragon, null);
});

test("the dossier carries the B-against-A cost and Branch C's refusal reasons word for word", () => {
  const room = openRoom(world, S3);
  const [a, b, c] = S3.branches.map((x) => evaluateBranch(room, x));
  assert.deepEqual(c.refusals, ["Support champion played in jungle: 0–24 games, below the 50-game floor", `${US} has fewer than 10 games of Lantern in jungle`]);
  const built = buildDossier(room, b, [a, c], b);
  const doc = plain(built.document);
  assert.match(doc, /What Branch B costs · against Branch A /);
  assert.ok(doc.includes(`Game 4 · ${US} comfort picks 16 left · spends Ironvale, Fenwick, Kite, Halo 16 left · spends Cairn, Harrow, Strafe, Tidebell`));
  assert.ok(doc.includes(`Game 4 · ${THEM} comfort picks 13 left · loses Sigil, Kite, Halo 16 left`));
  assert.ok(doc.includes(`${US} first dragon by 14:00 20–25% 55–60%`));
  for (const reason of c.refusals) {
    assert.ok(doc.includes(`Branch C · Off-meta flex: ${reason}`), reason);
    assert.ok(built.refusals.includes(`Branch C · Off-meta flex: ${reason}`), reason);
  }
  const lockedA = plain(buildDossier(room, b, [a, c], a).document);
  assert.match(lockedA, /What Branch B costs · against Branch A, the locked line/);
  const onC = plain(buildDossier(room, c, [a, b], b).document);
  assert.match(onC, /What Branch C costs · against Branch B, the locked line/);
  assert.ok(onC.includes(`Withheld · needs a scrim: ${c.refusals.join("; ")}`));
  for (const reason of c.refusals) assert.ok(onC.includes(`Your line (C · Off-meta flex): ${reason}`), reason);
  assert.match(onC, /Status: Needs a scrim · off support/);
});

const rooms = () =>
  ([["g3", S3], ["g4 default", S4], ["g4 after a", continueSeries(world, S3, branch("a"), S4)], ["g4 after b", continueSeries(world, S3, branch("b"), S4)]] as const).map(([id, scenario]) => {
    const room = openRoom(world, scenario);
    return { id, room, evals: scenario.branches.map((b) => evaluateBranch(room, b)) };
  });

test("every line the dossier prints is a line the coach can select in the room", () => {
  const name = `(?:${CHAMPIONS.map((c) => c.name).join("|")})`;
  const printedLine = new RegExp(`${name}(?: · ${name}){3}`, "g");
  for (const { id, room, evals } of rooms()) {
    const offered = new Set(evals.map((e) => lineText(e.projection.line)));
    for (const chosen of evals) {
      const printed = plain(buildDossier(room, chosen, evals.filter((e) => e !== chosen), null).document).match(printedLine) ?? [];
      assert.ok(printed.length >= evals.length, `${id}/${chosen.branch.id}`);
      assert.deepEqual(printed.filter((line) => !offered.has(line)), [], `${id}/${chosen.branch.id}`);
    }
  }
});

test("Game 3 states no Game 5 pool, and every pool stated is the pool that path's picks leave", () => {
  const comfort = (team: string, gone: Set<string>) => [...new Set(ROLES.flatMap((r) => world.pools[team][r].filter((n) => !gone.has(n))))].sort();
  const poolSection = (doc: string) => doc.slice(doc.indexOf("Comfort picks left by role"), doc.indexOf("Macro consequence"));
  const room3 = openRoom(world, S3);
  const evals3 = S3.branches.map((b) => evaluateBranch(room3, b));
  for (const l of evals3) {
    const section3 = poolSection(plain(buildDossier(room3, l, evals3.filter((e) => e !== l), null).document));
    assert.deepEqual([l.pools.now.game, l.pools.next?.game, l.pools.next?.conditional], [3, 4, false], l.branch.id);
    assert.ok(section3.includes(laterGameNote(3)), l.branch.id);
    assert.ok(!/Game 5[^.:]*? · (?:Cirrus Vanguard|Halcyon Forge)/.test(section3), `Game 3 ${l.branch.id} lists a Game 5 pool it cannot know`);
  }
  for (const l of evals3.filter((e) => e.supported)) {
    const s4 = continueSeries(world, S3, l.branch, S4);
    const room4 = openRoom(world, s4);
    const cost3 = lineCost(room3, l, alternativeTo(evals3, l, l.branch.id));
    assert.deepEqual([...cost3.selected.usLeft].sort(), comfort(US, room4.locks), `Game 3 ${l.branch.id}: its Game 4 pool is the pool Game 4 opens with`);
    assert.deepEqual([...cost3.selected.themLeft].sort(), comfort(THEM, room4.locks), l.branch.id);
    const evals4 = s4.branches.map((b) => evaluateBranch(room4, b));
    for (const m of evals4) {
      const id = `Game 4 ${m.branch.id} after Game 3 ${l.branch.id}`;
      const spent = new Set([...room4.locks, ...picksOf(m.projection.actions).map((a) => a.champion)]);
      const cost4 = lineCost(room4, m, alternativeTo(evals4, m, null));
      assert.deepEqual([cost4.game, cost4.conditional], [5, true], id);
      assert.deepEqual([...cost4.selected.usLeft].sort(), comfort(US, spent), id);
      assert.deepEqual([...cost4.selected.themLeft].sort(), comfort(THEM, spent), id);
      const section4 = poolSection(plain(buildDossier(room4, m, evals4.filter((e) => e !== m), null).document));
      assert.match(section4, /Game 5 happens only if the series is 2–2 after Game 4/, id);
      for (const n of [...comfort(US, spent), ...comfort(THEM, spent)]) assert.ok(section4.includes(n), `${id}: ${n} is left but not listed`);
      assert.ok(section4.includes("Role Game 5, if it happens · "), id);
      const names = section4.slice(section4.indexOf("Role Game 5"));
      for (const n of spent) assert.ok(!new RegExp(`\\b${n}\\b`).test(names), `${id}: ${n} is spent but listed for Game 5`);
    }
  }
});

function poolColumns(html: string): Record<string, Record<string, string>> {
  const table = html.match(/<table class="pools-t">(.*?)<\/table>/s)![1];
  const [head, ...rows] = [...table.matchAll(/<tr>(.*?)<\/tr>/gs)].map((tr) => [...tr[1].matchAll(/<t[hd]>(.*?)<\/t[hd]>/gs)].map((cell) => plain(cell[1]).trim()));
  return Object.fromEntries([US, THEM].map((team) => {
    const columns = head.flatMap((title, i) => (title.endsWith(` · ${team}`) ? [i] : []));
    assert.equal(columns.length, 1, `one pool column is headed ${team}`);
    return [team, Object.fromEntries(rows.map((row) => [row[0], row[columns[0]]]))];
  }));
}

test("each team's dossier pool column lists that team's own comfort picks, role by role", () => {
  for (const { id, room, evals } of rooms()) {
    for (const chosen of evals) {
      const gone = new Set([...room.locks, ...picksOf(chosen.projection.actions).map((a) => a.champion)]);
      const printed = poolColumns(buildDossier(room, chosen, evals.filter((e) => e !== chosen), null).document);
      for (const team of [US, THEM]) {
        const left = Object.fromEntries(ROLES.map((r) => [ROLE_LABEL[r], world.pools[team][r].filter((n) => !gone.has(n)).join(", ") || "none left"]));
        assert.deepEqual(printed[team], left, `${id}/${chosen.branch.id}: the column headed ${team}`);
      }
      assert.notDeepEqual(printed[US], printed[THEM], `${id}/${chosen.branch.id}`);
    }
  }
});

test("the downloaded dossier declares the device viewport its phone rules depend on", () => {
  const room = openRoom(world, S3);
  const [a, b, c] = S3.branches.map((x) => evaluateBranch(room, x));
  const head = buildDossier(room, a, [b, c], null).document.match(/<head>(.*?)<\/head>/s)![1];
  assert.ok(head.includes('<meta name="viewport" content="width=device-width, initial-scale=1">'));
  assert.match(head, /@media \(max-width:600px\)/);
});
