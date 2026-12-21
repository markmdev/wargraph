import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDossier } from "../src/dossier.ts";
import { decodeLink, encodeLink, type LinkView } from "../src/link.ts";
import { activeGame, vault } from "../src/scenario.ts";
import { applyAction, autoDraftGame, createNewSeries, lockGame, pinLine, STARTER_SERIES, undoAction, type SeriesState } from "../src/series.ts";
import { buildWorld, evaluateLine, lineCost, openRoom } from "../src/warroom.ts";

const world = buildWorld();
const fresh = () => createNewSeries({ teamA: "brightwater", teamB: "ironbloom", firstSide: "red", firstPick: "blue" });
const starter = STARTER_SERIES;

function roundTrip(s: SeriesState, view: LinkView = {}) {
  const hash = encodeLink(s, view);
  const link = decodeLink(new URL(hash, "https://example.org").hash);
  assert.ok(link.ok);
  assert.deepEqual(link.series, s);
  assert.deepEqual([link.line, link.section], [view.line ?? null, view.section ?? null]);
  assert.equal(encodeLink(link.series, link), hash);
  return link.series;
}

function refuse(hash: string, pattern?: RegExp) {
  const link = decodeLink(hash);
  assert.ok(!link.ok);
  assert.ok(["illegal", "format", "corrupt"].includes(link.code));
  assert.match(link.reason, pattern ?? /./);
  assert.ok(!("series" in link));
}

test("one canonical hash carries starter, empty, pinned and off-role drafts with an optional evidence selection", () => {
  roundTrip(starter);
  roundTrip(fresh());
  roundTrip(pinLine(fresh()), { line: "A" });
  const flex = pinLine(applyAction(starter, "Lantern", "JNG"));
  const back = roundTrip(undoAction(flex), { line: "C", section: "macro" });
  const e = evaluateLine(openRoom(world, back), back.pinnedLines[2]);
  assert.equal(e.supported, false);
  assert.equal(e.projection.actions[9].role, "JNG");
});

test("every step in every game round-trips including changing seats, many pins and the final result", () => {
  let s = fresh();
  for (let n = 1; n <= 5; n++) {
    const full = autoDraftGame(s, world);
    for (const action of activeGame(full).actions) {
      s = roundTrip(pinLine(s));
      s = applyAction(s, action);
    }
    const seat = n % 2 ? "blue" : "red";
    s = lockGame(roundTrip(s), n % 2 ? s.teamA : s.teamB, { firstSide: seat, firstPick: seat });
  }
  assert.equal(s.game, null);
  assert.equal(vault(roundTrip(s)).size, 50);
});

test("a receiver gets the sender's exact comparison, role pools, projections and downloadable dossier", () => {
  const a = pinLine(applyAction(fresh(), "Kestrin"));
  const sender = pinLine(applyAction(undoAction(a), "Aether"));
  const received = roundTrip(sender, { line: "B", section: "pools" });
  const read = (s: SeriesState) => {
    const room = openRoom(world, s);
    const [a, b] = s.pinnedLines.map((l) => evaluateLine(room, l));
    return { cost: lineCost(room, b, a), document: buildDossier(room, b, [a]).document };
  };
  assert.deepEqual(read(received), read(sender));
  assert.notEqual(received, sender);
  assert.notEqual(received.pinnedLines[0].actions, sender.pinnedLines[0].actions);
});

test("an accidental edit to a valid team, champion, or result is refused even if still legal", () => {
  const hash = encodeLink(starter);
  for (const bad of [hash.replace("cirrus", "northgate"), hash.replace("Lynx", "Greave"), hash.replace("blue.blue.blue", "blue.blue.red")]) {
    refuse(bad, /changed/);
  }
});

test("missing, duplicate, extra, stale and truncated fields never partially open", () => {
  const hash = encodeLink(starter, { line: "A", section: "draft" });
  for (const bad of [
    "", "#", "#why=macro&game=g3&line=a", "#series=%ZZ", hash.replace("series=1", "series=2"),
    hash.slice(0, -1), hash.split("&draft=")[0], hash + "&unknown=x", hash + "&line=A", hash + "&series=1.atlas.polaris",
    hash + "&draft=red.red", hash.replace("line=A", "line=Q"), hash.replace("why=draft", "why=%3Cscript%3E"),
    hash.replace("blue-Lynx", "blue-Lynx-extra-parts"), hash.replace("red-Thicket", "red-Thicket."),
    hash.replace("series=1.cirrus.halcyon", "series=1.cirrus.cirrus"), hash.replace("cirrus", "madeup"),
  ]) refuse(bad);
});

test("an illegal step in a finished game, current game or pinned draft fails the referee before the checksum", () => {
  const hash = encodeLink(starter);
  const cases: [string, RegExp][] = [
    [hash.replace("blue-Lynx", "blue-Unknown"), /unknown champion/],
    [hash.replace("red-Harrow", "red-Lynx"), /already used/],
    [hash.replace("red-Iridel-MID", "red-Aether-MID"), /Fearless-locked/],
    [hash.replace("red-Rune-MID", "red-Gloam-MID"), /already used/],
    [hash.replace("red-Rune-MID", "blue-Rune-MID"), /red pick/],
    [hash.replace("red-Rune-MID", "red-Rune"), /red pick/],
    [hash.replace("red-Rune-MID", "red-Rune-XX"), /valid role/],
    [hash.replace("red-Thicket", "red-Falcon"), /Fearless-locked/],
    [hash.replace("red-Ironvale-TOP", "red-Rune-TOP"), /already used/],
    [hash.replace("red-Ironvale-TOP", "red-Basalt-TOP"), /Fearless-locked/],
    [hash.replace("red-Ironvale-TOP", "red-Ironvale-MID"), /already filled/],
    [hash.replace("blue.blue.blue", "blue.blue.gold"), /winner/],
    [hash.replace("draft=red.red", "draft=green.red"), /side/],
    [hash.replace(".red-Mender-SUP", ""), /20/],
  ];
  for (const [bad, pattern] of cases) refuse(bad, pattern);
});

test("even correctly checksummed illegal drafts and pins are refused", () => {
  const game = activeGame(starter);
  const actions = [...game.actions];
  actions[6] = { ...actions[6], champion: "Corvid" };
  refuse(encodeLink({ ...starter, game: { ...game, actions } }), /Fearless/);
  refuse(encodeLink({ ...starter, pinnedLines: [{ letter: "A", actions }] }), /Fearless/);
  const finishedGames = starter.finishedGames.map((g) => ({ ...g, actions: g.actions.slice(1) }));
  refuse(encodeLink({ ...starter, finishedGames }), /Step/);
});

test("finished series cannot smuggle in a new game or line", () => {
  let s = fresh();
  for (let i = 0; i < 3; i++) s = lockGame(autoDraftGame(s, world), s.teamA);
  roundTrip(s, { section: "macro" });
  refuse(encodeLink({ ...s, game: activeGame(fresh()) }), /over/);
  refuse(encodeLink({ ...s, finishedGames: [...s.finishedGames, s.finishedGames[0]] }), /over/);
  refuse(encodeLink({ ...s, pinnedLines: [{ letter: "A", actions: [] }] }), /over/);
});

test("review links carry the selected game independently of the active pin and evidence section", () => {
  for (const game of [1, 2]) {
    const hash = encodeLink(starter, { game, line: "B", section: "pools" });
    const received = decodeLink(hash);
    assert.ok(received.ok);
    assert.deepEqual([received.game, received.line, received.section], [game, "B", "pools"]);
    assert.equal(encodeLink(received.series, received), hash);
  }
  for (const game of [0, -1, 1.5, 3, 5]) refuse(encodeLink(starter, { game }), /game/i);
});

test("labels and archived pins round trip and each pin follows its own game's vault", () => {
  const named = createNewSeries({ teamA: "brightwater", teamB: "ironbloom", firstSide: "red", firstPick: "blue", nameA: "北 & +%", nameB: "Été #2 <>" });
  const game = pinLine(autoDraftGame(pinLine(named), world));
  const next = lockGame(game, named.teamA);
  const second = lockGame(pinLine(autoDraftGame(next, world)), named.teamB);
  const back = roundTrip(second, { game: 1 });
  assert.deepEqual([back.nameA, back.nameB], ["北 & +%", "Été #2 <>"]);
  assert.deepEqual(back.finishedGames[0].pinnedLines, game.pinnedLines);
  const [first, last] = second.finishedGames;
  const invalid = [{ letter: "A", actions: [{ side: last.firstPick, kind: "ban" as const, champion: first.actions[6].champion }] }];
  refuse(encodeLink({ ...second, finishedGames: [first, { ...last, pinnedLines: invalid }] }), /Fearless-locked/);
});
