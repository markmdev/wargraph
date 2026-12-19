import assert from "node:assert/strict";
import { test } from "node:test";
import { followLink, formatLink, linkTo, parseLink } from "../src/link.ts";
import { SCENARIOS } from "../src/scenario.ts";
import { lockableIn, resolveScenario } from "../src/series.ts";
import { lockCurrent, openSession, selectBranch, switchScenario, type Session } from "../src/session.ts";
import { buildWorld, evaluateBranch, openRoom } from "../src/warroom.ts";

const world = buildWorld();
const lockable = lockableIn(world, SCENARIOS);
const follow = (hash: string, own: Session) => followLink(parseLink(hash), own, SCENARIOS, lockable);
const snapshot = (s: Session) => JSON.stringify({ scenario: s.scenario, selected: Object.fromEntries(s.selected), locked: Object.fromEntries(s.locked) });

function own(steps: readonly (readonly [string, string, boolean])[] = []): Session {
  const s = openSession(SCENARIOS);
  for (const [scenario, branch, lock] of steps) {
    switchScenario(s, scenario);
    selectBranch(s, branch);
    if (lock) lockCurrent(s);
  }
  return s;
}

function shown(s: Session) {
  const scenario = resolveScenario(world, SCENARIOS, s, s.scenario);
  const e = evaluateBranch(openRoom(world, scenario), scenario.branches.find((b) => b.id === s.selected.get(s.scenario))!);
  return JSON.stringify({ basis: scenario.basis, line: e.projection.line, pools: e.pools, bands: e.macro.bands, answer: e.projection.response.map((c) => c.champion) });
}

test("a link names the section, the game, the line and the earlier lock the game was built on", () => {
  const sender = own([["g3", "b", true], ["g4", "b", false]]);
  assert.equal(linkTo(sender, "pools"), "#why=pools&game=g4&line=b&basis=b");
  assert.equal(linkTo(own([["g4", "c", false]]), "macro"), "#why=macro&game=g4&line=c");
  assert.equal(linkTo(own([["g3", "b", true]]), "draft"), "#why=draft&game=g3&line=b");
  assert.deepEqual(parseLink("#why=pools&game=g4&line=b&basis=b"), { why: "pools", game: "g4", line: "b", basis: "b" });
  assert.deepEqual(parseLink(""), { why: null, game: null, line: null, basis: null });
  assert.deepEqual(parseLink("#why"), { why: "", game: null, line: null, basis: null });
  for (const view of [{ section: "pools", game: "g4", line: "b", basis: "b" }, { section: "vault", game: "g3", line: "a", basis: null }]) {
    const back = parseLink(formatLink(view));
    assert.deepEqual(back, { why: view.section, game: view.game, line: view.line, basis: view.basis });
  }
});

test("a shared Game 4 link shows the sender's Game 4, not the recipient's own", () => {
  const sender = own([["g3", "b", true], ["g4", "b", false]]);
  const link = linkTo(sender, "pools");
  for (const recipient of [own(), own([["g3", "a", true]]), own([["g3", "a", true], ["g4", "c", false]])]) {
    const before = snapshot(recipient);
    const target = follow(link, recipient)!;
    assert.equal(target.shared, true);
    assert.notEqual(target.session, recipient);
    assert.equal(shown(target.session), shown(sender));
    assert.equal(snapshot(recipient), before, "the recipient's own draft is untouched");
    assert.equal(linkTo(target.session, "pools"), link);
  }
  assert.notEqual(shown(own([["g4", "b", false]])), shown(sender), "without the basis the same game and line show different picks");
});

test("a link that agrees with your own locks just moves your own draft, and never changes a lock", () => {
  const mine = own([["g3", "b", true]]);
  const target = follow("#why=pools&game=g4&line=b&basis=b", mine)!;
  assert.equal(target.shared, false);
  assert.equal(target.session, mine);
  assert.equal(snapshot(mine), JSON.stringify({ scenario: "g4", selected: { g3: "b", g4: "b" }, locked: { g3: "b" } }));
  const fresh = own();
  const moved = follow("#why=pools&game=g4&line=b", fresh)!;
  assert.equal(moved.shared, false);
  assert.equal(snapshot(fresh), JSON.stringify({ scenario: "g4", selected: { g3: "a", g4: "b" }, locked: {} }));
  const locked = own([["g3", "b", true], ["g4", "b", true]]);
  follow("#why=draft&game=g3&line=c", locked);
  assert.equal(snapshot(locked), JSON.stringify({ scenario: "g3", selected: { g3: "c", g4: "b" }, locked: { g3: "b", g4: "b" } }));
});

test("a Game 4 link without a basis is the default preview even when you have locked Game 3", () => {
  const mine = own([["g3", "b", true]]);
  const before = snapshot(mine);
  const target = follow("#why=pools&game=g4&line=b", mine)!;
  assert.equal(target.shared, true);
  assert.equal(target.session.locked.size, 0);
  assert.equal(shown(target.session), shown(own([["g4", "b", false]])));
  assert.equal(snapshot(mine), before);
});

test("a link to a game, line or basis that cannot exist is refused whole", () => {
  for (const hash of ["#why=pools&game=g9&line=a", "#why=pools&game=g4&line=z", "#why=pools&game=g4&line=b&basis=zz", "#why=pools&game=g4&line=b&basis=c", "#why=pools&game=g3&line=a&basis=b"]) {
    const mine = own([["g3", "a", true]]);
    const before = snapshot(mine);
    assert.equal(follow(hash, mine), null, hash);
    assert.equal(snapshot(mine), before, hash);
  }
});

test("a link that names only a game keeps the line already picked there", () => {
  const mine = own([["g4", "c", false], ["g3", "a", false]]);
  const target = follow("#game=g4", mine)!;
  assert.equal(target.shared, false);
  assert.equal(snapshot(mine), JSON.stringify({ scenario: "g4", selected: { g3: "a", g4: "c" }, locked: {} }));
});
