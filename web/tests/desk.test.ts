import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { after } from "node:test";
import { buildDossier } from "../src/dossier.ts";
import { decodeLink, encodeLink } from "../src/link.ts";
import { SHOWCASE_SERIES } from "../src/showcase.ts";
import { score } from "../src/scenario.ts";
import { restoreSession, SESSION_KEY } from "../src/session.ts";
import { CHAMPIONS } from "../src/champions.ts";
import { schematic } from "../src/schematic.ts";
import { applyAction, autoDraftGame, createNewSeries, lockGame, pinLine, STARTER_SERIES } from "../src/series.ts";
import { monogram, sigil } from "../src/sigils.ts";
import { buildView, resultLine, stepLabel, type DeskActions, type DeskView, type ViewInput } from "../src/view.ts";
import { buildWorld, comfortLeft, comfortToday } from "../src/warroom.ts";

const world = buildWorld();
const look = (input: Partial<ViewInput>) => buildView(world, { series: STARTER_SERIES, line: null, game: null, shared: false, target: null, notice: null, unsaved: null, broken: null, ...input });

test("every champion gets its own two-letter monogram and a stable sigil", () => {
  const marks = CHAMPIONS.map((c) => monogram(c.name));
  assert.equal(new Set(marks).size, CHAMPIONS.length);
  assert.ok(marks.every((m) => /^[A-Z][a-z]$/.test(m)));
  for (const c of CHAMPIONS) assert.equal(sigil(c.name), sigil(c.name));
  assert.equal(new Set(CHAMPIONS.map((c) => sigil(c.name))).size, CHAMPIONS.length);
});

test("the board names the step on the clock for the draft and for a pinned line", () => {
  const draft = look({});
  assert.deepEqual([draft.review, draft.editable, draft.lines.map((l) => l.letter)], [false, true, [null, "A", "B"]]);
  assert.deepEqual([stepLabel(draft.step!), draft.step!.team.name, draft.step!.index], ["Red pick 2", "Cirrus Vanguard", 9]);
  const pinned = look({ line: "A" });
  assert.deepEqual([pinned.current.letter, stepLabel(pinned.step!), pinned.step!.index], ["A", "Blue pick 3", 11]);
  assert.equal(look({ target: "SUP" }).step!.role, "SUP");
  assert.equal(look({ shared: true }).editable, false);
});

test("a finished game opens read-only with the vault it was drafted under", () => {
  const first = look({ game: 1 });
  assert.deepEqual([first.review, first.editable, first.step, first.room.game.number, first.room.locks.size, first.lines.length], [true, false, null, 1, 0, 1]);
  const second = look({ game: 2 });
  assert.deepEqual([second.room.game.number, second.room.locks.size, second.current.actions.length], [2, 10, 20]);
  let over = STARTER_SERIES;
  while (over.game) over = lockGame(autoDraftGame(over, world), over.teamA);
  const done = buildView(world, { series: over, line: null, game: null, shared: false, target: null, notice: null, unsaved: null, broken: null });
  assert.deepEqual([done.review, done.step, done.room.game.number], [true, null, over.finishedGames.length]);
});

test("reopen eligibility uses the live draft and selection, including during review", () => {
  const empty = lockGame(autoDraftGame(STARTER_SERIES, world), STARTER_SERIES.teamA);
  const pinned = pinLine(empty);
  const full = autoDraftGame(pinned, world);
  assert.equal(look({ series: empty }).canReopen, true);
  assert.equal(look({ series: pinned, line: "A" }).canReopen, false);
  assert.equal(look({ series: full, line: "A" }).canReopen, false);
  assert.equal(look({ series: full }).canReopen, false);
  assert.equal(look({ series: full, game: 3 }).canReopen, true);
  assert.equal(look({ series: full, game: 2 }).canReopen, false);
  assert.equal(look({ series: empty, shared: true }).canReopen, false);
  assert.equal(look({ series: full, game: 3, shared: true }).canReopen, false);
});

for (const losses of [0, 1, 2]) {
  test(`reselecting the 3–${losses} clincher preserves the board, vault and exported result`, () => {
    let series = createNewSeries({ teamA: "verdant", teamB: "northgate", firstSide: "red", firstPick: "blue" });
    for (let i = 0; i < losses + 3; i++) series = lockGame(autoDraftGame(series, world), i < losses ? series.teamB : series.teamA);
    const final = look({ series });
    const selected = look({ series, game: losses + 3 });
    assert.deepEqual(score(selected.room.series), [3, losses]);
    assert.equal(selected.room.locks.size, (losses + 2) * 10);
    assert.equal(selected.current.pools.next, null);
    const dossier = buildDossier(selected.room, selected.current);
    assert.equal(dossier.document, buildDossier(final.room, final.current).document);
    assert.ok(dossier.body.includes(`3–${losses}`));
    assert.ok(!dossier.body.includes(`Game ${4 + losses}`));
    assert.equal(selected.canReopen, true);
    assert.equal(look({ series, shared: true }).canReopen, false);
  });
}

test("a renamed series shows its own tags on the evidence map and names the rosters in the dossier", () => {
  const renamed = createNewSeries({ teamA: "cirrus", teamB: "halcyon", nameA: "Cloud9", nameB: "FlyQuest", firstSide: "blue", firstPick: "blue" });
  const v = look({ series: renamed });
  const map = schematic(v.current.macro, { blue: 0.5, red: 0.3, neither: 0.2 }, v.room);
  assert.match(map, />C9</);
  assert.match(map, />FLY</);
  assert.doesNotMatch(map, />(CV|HF)</);
  const attribution = "Cloud9 (Cirrus Vanguard roster) vs FlyQuest (Halcyon Forge roster)";
  const dossier = buildDossier(v.room, v.current);
  assert.ok(dossier.body.includes(attribution), "the preview names the rosters");
  assert.ok(dossier.document.includes(attribution), "the downloaded file names the rosters");
  assert.ok(!dossier.body.includes("Invented teams"), "the disclaimer does not contradict a real name in the title");
  const half = look({ series: { ...renamed, nameB: undefined } });
  assert.ok(buildDossier(half.room, half.current).body.includes("Cloud9 (Cirrus Vanguard roster) vs Halcyon Forge."));
  const plain = look({});
  const own = buildDossier(plain.room, plain.current).body;
  assert.ok(!own.includes("roster)") && own.includes("Invented teams, champions and games."));
  assert.match(schematic(plain.current.macro, { blue: 0.5, red: 0.3, neither: 0.2 }, plain.room), />CV</);
});

test("a withheld estimate gives each cause once, in plain words, across every pinned line", () => {
  const series = pinLine(applyAction(STARTER_SERIES, "Lantern", "JNG"));
  const v = look({ series });
  const refused = v.lines.filter((line) => !line.supported);
  assert.deepEqual(refused.map((line) => line.letter), [null, "C"]);
  const causes = v.current.refusals;
  assert.equal(causes[0], "No games on Lantern in jungle", "the reason a coach can act on comes first");
  assert.match(causes.at(-1)!, /^Not enough matching synthetic games with a \w+ champion played in jungle$/);
  assert.equal(new Set(causes).size, causes.length);
  const dossier = buildDossier(v.room, v.current, v.lines.filter((line) => line !== v.current));
  assert.deepEqual(dossier.refusals, causes, "two lines with the same causes list them once");
  for (const cause of causes) assert.equal(dossier.body.split(`${cause}.`).length - 1, 1, cause);
  assert.doesNotMatch(dossier.body, /floor|cohort|series carries|outcome has|\d+–\d+ games/);
});

test("the pin guard refuses a copy of an existing line and stops at six", () => {
  assert.equal(look({}).pinBlocked, null);
  const copy = pinLine(STARTER_SERIES);
  assert.equal(look({ series: copy }).pinBlocked, "Already pinned");
  const next = (s = copy) => look({ series: s }).current.projection.actions[s.game!.actions.length].champion;
  let s = copy;
  while (s.pinnedLines.length < 6) s = pinLine(applyAction(s, next(s)));
  assert.equal(look({ series: s }).pinBlocked, "Already pinned");
  const moved = applyAction(s, next(s));
  assert.equal(look({ series: moved }).pinBlocked, "Max 6 lines pinned");
  assert.equal(look({ series: moved, game: 1 }).pinBlocked, null, "a finished game has no pin button to explain");
});

// WHY: Capture the desk's actual action handlers at the render boundary, including the guards behind disabled buttons.
const surfaces: Record<string, string> = {
  "shell.ts": "export function mountShell(_, actions) { window.actions = actions } export function renderShell(view) { window.view = view }",
  "board.ts": "export function openMove() {} export function mountBoard() {} export function renderBoard() {} ",
  "pool.ts": "export function openPool() {} export function mountPool() {} export function resetPoolFilter() {}",
  "setup.ts": "export function mountSetup() {} export function openSetup() {}",
  "faces.ts": "export function watchPortraits() {}",
  "cost.ts": "export function mountCost() {} export function renderCost() {}",
  "dossier-dialog.ts": "export function mountDossier() {} export function openDossier() {}",
  "evidence.ts": `
    export const isSection = s => s === "macro" || s === "pools", evidenceSection = () => window.section ?? null;
    export function openEvidence(_, s = "macro") { window.section = s }
    export function closeEvidence() { window.section = null }
    export function mountEvidence() {} export function renderEvidence() {}`,
};
const hooks = registerHooks({
  load(url, context, next) {
    const source = url.endsWith(".css") ? "" : surfaces[url.split("/").at(-1)!];
    return source === undefined ? next(url, context) : { format: "module", source, shortCircuit: true };
  },
});
after(() => {
  hooks.deregister();
  for (const key of ["window", "document"]) Reflect.deleteProperty(globalThis, key);
});

let instance = 0;
async function desk(hash = "", saved: string | null = encodeLink(STARTER_SERIES)) {
  const location = new URL(hash, "https://example.org/");
  const data = new Map(saved === null ? [] : [[SESSION_KEY, saved]]);
  const localStorage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  };
  const handlers = new Map();
  const host = {
    localStorage, sessionStorage: { getItem: () => null }, location,
    history: { pushState() {}, replaceState: (_: unknown, __: string, url: string) => { location.href = new URL(url, location).href; } },
    addEventListener: (key: string, listener: Function) => handlers.set(key, listener),
    actions: null! as DeskActions, view: null! as DeskView,
    raw: () => localStorage.getItem(SESSION_KEY),
    saved: () => restoreSession(localStorage),
    navigate(next: string) { location.hash = next; handlers.get("popstate")({ state: null }); },
    undo(key: "metaKey" | "ctrlKey") { handlers.get("keydown")({ [key]: true, key: "z", target: { closest: () => null }, preventDefault() {} }); },
  };
  Object.assign(globalThis, { window: host, document: { documentElement: { dataset: {} }, querySelector() {} } });
  await import(`../src/main.ts?desk=${instance++}`);
  return host;
}

test("a move from a pinned line cannot replace a longer live draft, even through the action handler", async () => {
  const live = applyAction(pinLine(SHOWCASE_SERIES), "Taliyah");
  const d = await desk("", encodeLink(live, { line: "A" }));
  const saved = d.raw();
  d.actions.move(7, "JNG");
  assert.equal(d.view.current.letter, "A");
  assert.equal(d.raw(), saved);
  d.actions.viewLine(null);
  assert.deepEqual(d.view.current.actions, live.game!.actions);
  d.actions.move(7, "JNG");
  const restored = d.saved().series;
  assert.equal(restored.game!.actions[7].role, "JNG");
  assert.deepEqual(restored.pinnedLines, live.pinnedLines);
});

test("neither Undo shortcut nor the action buttons erase the live draft behind an empty pin", async () => {
  const d = await desk();
  const a = d.actions;
  a.autoDraft();
  a.lock(d.view.series.teamA);
  a.pin();
  a.autoDraft();
  a.pin();
  a.viewLine("A");
  const saved = d.saved();
  assert.equal(saved.series.game?.actions.length, 20);
  assert.equal(saved.series.pinnedLines.length, 2);
  for (const undo of [() => d.undo("metaKey"), () => d.undo("ctrlKey"), a.undo, a.reopen]) {
    undo();
    assert.deepEqual(d.saved(), saved);
  }
  a.openGame(3);
  d.undo("metaKey");
  assert.deepEqual(d.saved(), saved);
  a.reopen();
  assert.equal(d.saved().series.game?.number, 3);
  assert.deepEqual(d.saved().series.pinnedLines, STARTER_SERIES.pinnedLines);
});

test("lock rejects partial drafts and pins, and records the selected complete line exactly", async () => {
  const d = await desk();
  const a = d.actions;
  const winner = d.view.series.teamA;
  a.lock(winner);
  assert.equal(d.view.current.actions.length, 9);
  a.viewLine("A");
  a.lock(winner);
  assert.equal(d.view.current.actions.length, 11);
  a.autoDraft();
  a.pin();
  const full = d.view.current.actions;
  a.undo();
  assert.equal(d.view.current.actions.length, 19);
  a.lock(winner);
  assert.equal(d.view.room.game.number, 3);
  a.viewLine("C");
  a.lock(winner);
  assert.equal(d.view.room.game.number, 4);
  assert.deepEqual(d.saved().series.finishedGames.at(-1)?.actions, full);
  d.undo("ctrlKey");
  assert.deepEqual(d.view.current.actions, full);
});

test("an explicit slot beats the likely pick role and survives a reload", async () => {
  const d = await desk();
  d.actions.viewLine("A");
  d.actions.target("SUP");
  d.actions.play("Obelisk", "TOP");
  assert.equal(d.saved().series.game?.actions[11].role, "SUP");
});

test("identical starter snapshots preview separately on load and hash change", async () => {
  const local = encodeLink(STARTER_SERIES, { line: "A" });
  const incoming = encodeLink(STARTER_SERIES, { line: "B" });
  const d = await desk(incoming, local);
  assert.equal(d.view.shared, true);
  assert.equal(d.view.current.letter, "B");
  d.undo("ctrlKey");
  d.actions.reopen();
  assert.equal(d.raw(), local);
  d.actions.leaveShared();
  assert.equal(d.view.current.letter, "A");
  d.navigate(incoming);
  assert.equal(d.view.editable, false);
  assert.equal(d.raw(), local);
  d.actions.adoptShared();
  assert.equal(d.view.editable, true);
  assert.equal(d.raw(), incoming);
});

test("shared pin and review changes update the address without changing the saved draft", async () => {
  const local = encodeLink(createNewSeries({ teamA: "verdant", teamB: "northgate", firstSide: "blue", firstPick: "red" }));
  const d = await desk(encodeLink(STARTER_SERIES, { line: "B" }), local);
  d.actions.viewLine("A");
  assert.equal(d.location.hash, encodeLink(STARTER_SERIES, { line: "A" }));
  d.actions.openGame(1);
  d.actions.openEvidence();
  const review = decodeLink(d.location.hash);
  assert.ok(review.ok);
  assert.deepEqual([review.game, review.line, review.section], [1, "A", "macro"]);
  d.navigate(d.location.hash);
  assert.equal(d.view.room.game.number, 1);
  assert.equal(d.raw(), local);
});

test("adopting while reviewing a past game goes straight back to the shared editable pin", async () => {
  const local = encodeLink(createNewSeries({ teamA: "verdant", teamB: "northgate", firstSide: "red", firstPick: "red" }));
  const d = await desk(encodeLink(STARTER_SERIES, { line: "B" }), local);
  d.actions.openGame(1);
  assert.equal(d.view.review, true);
  d.actions.adoptShared();
  assert.equal(d.view.editable, true);
  assert.equal(d.view.room.game.number, 3);
  assert.equal(d.view.current.letter, "B");
  assert.equal(d.location.hash, "");
});

test("a stale winner confirmation cannot endorse an unsupported pinned draft", async () => {
  const d = await desk();
  d.actions.play("Lantern", "JNG");
  d.actions.autoDraft();
  d.actions.pin();
  d.actions.viewLine("C");
  assert.equal(d.view.current.supported, false);
  d.actions.lock(d.view.series.teamA);
  assert.equal(d.view.room.game.number, 3);
  d.actions.viewLine(null);
  d.actions.lock(d.view.series.teamA);
  assert.equal(d.view.room.game.number, 4);
});

test("the desk refuses a duplicate pin and a seventh line through the real pin action", async () => {
  const d = await desk();
  const a = d.actions;
  const next = () => d.view.current.projection.actions[d.view.current.actions.length].champion;
  a.pin();
  assert.equal(d.view.series.pinnedLines.length, 3);
  a.pin();
  assert.equal(d.view.series.pinnedLines.length, 3, "a second press pinned the same draft again");
  for (let i = 0; i < 8 && d.view.series.pinnedLines.length < 6; i++) {
    a.play(next());
    a.pin();
  }
  assert.deepEqual(d.view.series.pinnedLines.map((line) => line.letter), ["A", "B", "C", "D", "E", "F"]);
  a.play(next());
  assert.equal(d.view.pinBlocked, "Max 6 lines pinned");
  a.pin();
  assert.equal(d.saved().series.pinnedLines.length, 6);
});

test("Starter series, New series and Edit this draft never drop a changed series: Undo or the shortcut brings it back", async () => {
  const d = await desk();
  const a = d.actions;
  a.loadExample("synthetic");
  assert.equal(d.view.notice?.undo, undefined, "an untouched starter has nothing to bring back");
  a.play(d.view.current.projection.actions[d.view.current.actions.length].champion);
  a.pin();
  const mine = d.raw();
  assert.ok(mine);

  a.loadExample("showcase");
  assert.equal(d.raw(), null);
  assert.deepEqual([d.view.notice?.text, d.view.notice?.undo], ["Example series loaded", true]);
  a.restoreSeries();
  a.loadExample("synthetic");
  assert.equal(d.raw(), encodeLink(STARTER_SERIES));
  assert.deepEqual([d.view.notice?.text, d.view.notice?.undo], ["Synthetic example loaded", true]);
  a.viewLine("A");
  a.openGame(1);
  assert.equal(d.view.notice?.undo, true, "looking around keeps the way back");
  d.undo("metaKey");
  assert.equal(d.raw(), mine);
  assert.equal(d.view.notice?.undo, undefined);

  a.startSeries(createNewSeries({ teamA: "verdant", teamB: "northgate", nameA: "Cloud9", nameB: "FlyQuest", firstSide: "blue", firstPick: "blue" }));
  assert.deepEqual([d.view.notice?.text, d.view.notice?.undo], ["New series · Cloud9 vs FlyQuest", true]);
  a.restoreSeries();
  assert.equal(d.raw(), mine);

  d.navigate(encodeLink(STARTER_SERIES, { line: "B" }));
  d.undo("ctrlKey");
  assert.equal(d.raw(), mine, "the shortcut does nothing while a shared draft is on screen");
  a.adoptShared();
  assert.equal(d.view.notice?.undo, true);
  d.undo("ctrlKey");
  assert.equal(d.raw(), mine);

  a.loadExample("synthetic");
  a.play(d.view.current.projection.actions[d.view.current.actions.length].champion);
  assert.equal(d.view.notice?.undo, undefined, "editing the new series ends the offer");
  d.undo("metaKey");
  assert.equal(d.view.current.actions.length, STARTER_SERIES.game!.actions.length, "the shortcut is back to undoing one step");
  assert.notEqual(d.raw(), mine);
});

test("a broken link says so and names what is on screen instead", async () => {
  const bad = `${encodeLink(STARTER_SERIES).slice(0, -3)}`;
  const first = await desk(bad, null);
  assert.equal(first.view.broken, "This link is broken. Here’s an example series.");
  assert.equal(first.view.notice, null);
  first.actions.undo();
  assert.equal(first.view.broken, null, "the warning leaves once the visitor starts drafting");
  const own = await desk(bad, encodeLink(createNewSeries({ teamA: "verdant", teamB: "northgate", firstSide: "blue", firstPick: "red" })));
  assert.equal(own.view.broken, "This link is broken. Here’s your own draft.");
});

test("a locked game shows the score after it, not before", () => {
  assert.deepEqual(look({ game: 1 }).room.tally, [1, 0]);
  assert.deepEqual(look({ game: 2 }).room.tally, [1, 1]);
  assert.deepEqual(look({}).room.tally, [1, 1]);
  const first = look({ game: 1 });
  assert.ok(buildDossier(first.room, first.current).body.includes("series 1–0"));
});

test("a pick the team barely plays costs today's comfort even when it saves next game's pool", () => {
  const read = (champion: string) => {
    const v = look({ series: applyAction({ ...STARTER_SERIES, pinnedLines: [] }, champion) });
    const { comfort, picks } = comfortToday(v.room, v.current, "us");
    return { today: `${comfort}/${picks}`, next: comfortLeft(v.current.pools.next, "us").length, line: resultLine(v), why: v.current.refusals[0] };
  };
  const vantor = read("Vantor");
  const kite = read("Kite");
  assert.ok(vantor.next > kite.next);
  assert.deepEqual([vantor.today, kite.today], ["4/5", "5/5"]);
  assert.equal(vantor.line, "Today: 4/5 comfort · G4: 17 vs 12 projected");
  assert.equal(vantor.why, "Only 2 games on Vantor in top");
});
