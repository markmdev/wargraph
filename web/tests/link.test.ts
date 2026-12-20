import assert from "node:assert/strict";
import { test } from "node:test";
import { followLink, formatLink, linkTo, openLink, parseLink } from "../src/link.ts";
import { SCENARIOS } from "../src/scenario.ts";
import { lockableIn, resolveScenario } from "../src/series.ts";
import { lockCurrent, openSession, selectBranch, switchScenario, type Session } from "../src/session.ts";
import { alternativeTo, buildWorld, evaluateBranch, lineCost, openRoom } from "../src/warroom.ts";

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

function comparison(s: Session) {
  const scenario = resolveScenario(world, SCENARIOS, s, s.scenario);
  const room = openRoom(world, scenario);
  const evals = scenario.branches.map((b) => evaluateBranch(room, b));
  const chosen = evals.find((e) => e.branch.id === s.selected.get(s.scenario))!;
  const cost = lineCost(room, chosen, alternativeTo(evals, chosen, s.locked.get(s.scenario) ?? null));
  return `${chosen.branch.id} against ${cost.alternative.eval.branch.id} (${cost.alternative.dragon?.join("–")}%)`;
}

test("a link names the section, the game, the line, the earlier lock the game was built on and the lock in that game", () => {
  const sender = own([["g3", "b", true], ["g4", "b", false]]);
  assert.equal(linkTo(sender, "pools"), "#why=pools&game=g4&line=b&basis=b");
  assert.equal(linkTo(own([["g4", "c", false]]), "macro"), "#why=macro&game=g4&line=c");
  assert.equal(linkTo(own([["g3", "b", true]]), "draft"), "#why=draft&game=g3&line=b&lock=b");
  assert.equal(linkTo(own([["g3", "b", true], ["g3", "c", false]]), "macro"), "#why=macro&game=g3&line=c&lock=b");
  assert.equal(linkTo(own([["g3", "b", true], ["g4", "a", true], ["g4", "c", false]]), "pools"), "#why=pools&game=g4&line=c&basis=b&lock=a");
  assert.deepEqual(parseLink("#why=pools&game=g4&line=b&basis=b&lock=a"), { why: "pools", game: "g4", line: "b", basis: "b", lock: "a" });
  assert.deepEqual(parseLink(""), { why: null, game: null, line: null, basis: null, lock: null });
  assert.deepEqual(parseLink("#why"), { why: "", game: null, line: null, basis: null, lock: null });
  for (const view of [{ section: "pools", game: "g4", line: "b", basis: "b", lock: "a" }, { section: "vault", game: "g3", line: "a", basis: null, lock: null }]) {
    const back = parseLink(formatLink(view));
    assert.deepEqual(back, { why: view.section, game: view.game, line: view.line, basis: view.basis, lock: view.lock });
  }
});

test("a shared link shows the recipient the comparison the sender saw", () => {
  const sender = own([["g3", "b", true], ["g3", "c", false]]);
  const link = linkTo(sender, "macro");
  assert.equal(comparison(sender), "c against b (20–25%)");
  for (const recipient of [own(), own([["g3", "a", true]]), own([["g3", "b", true]])]) {
    const before = snapshot(recipient);
    const target = follow(link, recipient)!;
    assert.equal(comparison(target), comparison(sender), link);
    assert.equal(linkTo(target, "macro"), link);
    if (target !== recipient) assert.equal(snapshot(recipient), before, "the recipient's own draft is untouched");
  }
  assert.equal(follow(link, own([["g3", "b", true]])) !== null && follow(link, own()) !== null, true);
  const mine = own([["g3", "b", true]]);
  assert.equal(follow(link, mine), mine, "the same lock is your own draft, not a preview");
  assert.equal(comparison(follow("#why=macro&game=g3&line=c", own([["g3", "b", true]]))!), "c against a (55–60%)", "a link without a lock is shown without yours");
  const deep = own([["g3", "b", true], ["g4", "a", true], ["g4", "c", false]]);
  assert.equal(comparison(follow(linkTo(deep, "pools"), own())!), comparison(deep));
});

test("a shared Game 4 link shows the sender's Game 4, not the recipient's own", () => {
  const sender = own([["g3", "b", true], ["g4", "b", false]]);
  const link = linkTo(sender, "pools");
  for (const recipient of [own(), own([["g3", "a", true]]), own([["g3", "a", true], ["g4", "c", false]])]) {
    const before = snapshot(recipient);
    const target = follow(link, recipient)!;
    assert.notEqual(target, recipient);
    assert.equal(shown(target), shown(sender));
    assert.equal(snapshot(recipient), before, "the recipient's own draft is untouched");
    assert.equal(linkTo(target, "pools"), link);
  }
  assert.notEqual(shown(own([["g4", "b", false]])), shown(sender), "without the basis the same game and line show different picks");
});

test("a link that agrees with your own locks just moves your own draft, and never changes a lock", () => {
  const mine = own([["g3", "b", true]]);
  const target = follow("#why=pools&game=g4&line=b&basis=b", mine)!;
  assert.equal(target, mine);
  assert.equal(snapshot(mine), JSON.stringify({ scenario: "g4", selected: { g3: "b", g4: "b" }, locked: { g3: "b" } }));
  const fresh = own();
  assert.equal(follow("#why=pools&game=g4&line=b", fresh), fresh);
  assert.equal(snapshot(fresh), JSON.stringify({ scenario: "g4", selected: { g3: "a", g4: "b" }, locked: {} }));
  const locked = own([["g3", "b", true], ["g4", "b", true]]);
  assert.equal(follow("#why=draft&game=g3&line=c&lock=b", locked), locked);
  assert.equal(snapshot(locked), JSON.stringify({ scenario: "g3", selected: { g3: "c", g4: "b" }, locked: { g3: "b", g4: "b" } }));
});

test("a Game 4 link without a basis is the default preview even when you have locked Game 3", () => {
  const mine = own([["g3", "b", true]]);
  const before = snapshot(mine);
  const target = follow("#why=pools&game=g4&line=b", mine)!;
  assert.notEqual(target, mine);
  assert.equal(target.locked.size, 0);
  assert.equal(shown(target), shown(own([["g4", "b", false]])));
  assert.equal(snapshot(mine), before);
});

const BAD_LINKS = [
  "#why=pools&game=g9&line=a",
  "#why=pools&game=g4&line=z",
  "#why=pools&game=g4&line=b&basis=zz",
  "#why=pools&game=g4&line=b&basis=c",
  "#why=pools&game=g3&line=a&basis=b",
  "#why=macro&game=g3&line=a&lock=zz",
  "#why=macro&game=g3&line=a&lock=c",
];

test("a link to a game, line, basis or lock that cannot exist is refused whole", () => {
  for (const hash of BAD_LINKS) {
    const mine = own([["g3", "a", true]]);
    const before = snapshot(mine);
    assert.equal(follow(hash, mine), null, hash);
    assert.equal(snapshot(mine), before, hash);
  }
});

test("a link that names only a game keeps the line already picked there", () => {
  const mine = own([["g4", "c", false], ["g3", "a", false]]);
  assert.equal(follow("#game=g4", mine), mine);
  assert.equal(snapshot(mine), JSON.stringify({ scenario: "g4", selected: { g3: "a", g4: "c" }, locked: {} }));
});

const open = (hash: string, current: Session, mine: Session) => openLink(parseLink(hash), current, mine, SCENARIOS, lockable);

test("a refused link leaves any earlier preview and lands on your own draft", () => {
  for (const hash of [...BAD_LINKS, "#line=z"]) {
    const mine = own([["g3", "a", true]]);
    const before = snapshot(mine);
    const preview = open("#why=pools&game=g4&line=b&basis=b", mine, mine);
    assert.equal(preview.refused, false);
    assert.notEqual(preview.session, mine, "the first link is a preview of someone else's draft");
    const after = open(hash, preview.session, mine);
    assert.equal(after.refused, true, hash);
    assert.equal(after.session, mine, hash);
    assert.equal(snapshot(mine), before, hash);
  }
  const mine = own();
  const preview = open("#why=pools&game=g4&line=b&basis=b", mine, mine).session;
  const moved = open("#line=c", preview, mine);
  assert.deepEqual([moved.refused, moved.session === preview, preview.selected.get("g4")], [false, true, "c"]);
  assert.deepEqual(open("", preview, mine), { session: preview, refused: false });
});

test("a lock or a basis that names no game is refused, while a section or a line alone still moves the draft on screen", () => {
  const shared = "#why=pools&game=g4&line=b&basis=b&lock=a";
  for (const hash of ["#why=pools&lock=c", "#why=pools&lock=a", "#why=macro&line=c&basis=z", "#why=pools&basis=b"]) {
    const mine = own([["g3", "a", true]]);
    const before = snapshot(mine);
    const preview = open(shared, mine, mine).session;
    assert.notEqual(preview, mine, "the first link is a preview of someone else's draft");
    const after = open(hash, preview, mine);
    assert.deepEqual([after.refused, after.session === mine], [true, true], hash);
    assert.equal(snapshot(mine), before, hash);
  }
  const mine = own([["g3", "a", true]]);
  const preview = open(shared, mine, mine).session;
  assert.deepEqual(open("#why=macro", preview, mine), { session: preview, refused: false });
  const moved = open("#why=macro&line=c", preview, mine);
  assert.deepEqual([moved.refused, moved.session === preview, preview.selected.get("g4")], [false, true, "c"]);
});
