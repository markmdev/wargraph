import assert from "node:assert/strict";
import { test } from "node:test";
import { EXAMPLE, ROLES, type Role } from "../src/champions.ts";
import { buildDossier } from "../src/dossier.ts";
import { LEAGUE, portraitUrl } from "../src/league.ts";
import { decodeLink, encodeLink } from "../src/link.ts";
import { RIOT_NOTICE } from "../src/notice.ts";
import { createOwnSeries, editOwnTeams, EMPTY_POOLS, type EarlierGame, type OwnSeries } from "../src/own.ts";
import { previewPick } from "../src/pool-fit.ts";
import { score, vault, type RolePools } from "../src/scenario.ts";
import { bestOpen, matches, readNames } from "../src/search.ts";
import { applyAction, lockGame, movePick, pinLine, STARTER_SERIES, undoAction, type SeriesState } from "../src/series.ts";
import { buildView, resultLine, seriesStatus } from "../src/view.ts";
import { buildWorld, comfortLeft, lineCost, offComfort } from "../src/warroom.ts";

const world = buildWorld();
const pool = (text: string): RolePools => {
  const [TOP, JNG, MID, BOT, SUP] = text.split("/").map((names) => readNames(LEAGUE, names).names);
  return { TOP, JNG, MID, BOT, SUP };
};
const MINE = pool("Aatrox, K'Sante, Gnar, Rumble/Lee Sin, Vi, Nunu & Willump/Ahri, Azir, Orianna/Jinx, Kai'Sa, Ezreal/Rakan, Leona, Rell");
const THEIRS = pool("Jax, Ornn/Maokai, Nocturne/Yone, Aurora/Ashe, Zeri/Thresh, Braum");
const EARLIER: EarlierGame[] = [
  { side: "blue", winner: "blue", picksA: ["Gnar", "Vi", "Azir", "Jinx", "Leona"], picksB: ["Jax", "Maokai", "Yone", "Ashe", "Thresh"] },
  { side: "red", winner: "blue", picksA: ["Rumble", "Nunu & Willump", "Orianna", "Kai'Sa", "Rell"], picksB: ["Ornn", "Pantheon", "Galio", "Corki", "Braum"] },
];
const own = (change: Partial<OwnSeries> = {}) =>
  createOwnSeries({ nameA: "River City", nameB: "Harbor Nine", firstSide: "blue", firstPick: "blue", pools: { teamA: MINE, teamB: THEIRS }, earlier: EARLIER, ...change });
const play = (series: SeriesState, names: string[]) => names.reduce((s, name) => applyAction(s, name), series);
const look = (series: SeriesState, game: number | null = null) => buildView(world, { series, line: null, game, shared: false, target: null, notice: null, unsaved: null, broken: null });
const BANS = ["Akali", "Draven", "Zed", "Fiora", "Yuumi", "Teemo"];

test("the League list is separate from the invented one and each champion has a portrait address", () => {
  assert.ok(LEAGUE.champions.length > 170);
  assert.equal(new Set(LEAGUE.champions.map((c) => c.id)).size, LEAGUE.champions.length);
  assert.deepEqual(LEAGUE.champions.filter((c) => EXAMPLE.byName.has(c.name)), []);
  for (const c of LEAGUE.champions) {
    assert.match(c.id, /^[A-Za-z]+$/);
    assert.ok([c.role, ...c.flex].every((role) => ROLES.includes(role)), c.name);
  }
  assert.match(portraitUrl("Ahri"), /^https:\/\/ddragon\.leagueoflegends\.com\/cdn\/[\d.]+\/img\/champion\/Ahri\.png$/);
});

test("search finds real champions the way coaches type them, closest first", () => {
  const first = (text: string) => matches(LEAGUE, text)[0]?.champion.name;
  for (const name of ["Ahri", "Jinx", "Lee Sin", "Azir", "Vi"]) assert.equal(first(name), name);
  assert.deepEqual(["leesin", "kaisa", "ksante", "mf", "wukong", "mundo", "bel veth"].map(first), ["Lee Sin", "Kai'Sa", "K'Sante", "Miss Fortune", "Wukong", "Dr. Mundo", "Bel'Veth"]);
  assert.equal(matches(LEAGUE, "zzz").length, 0);
  assert.equal(matches(LEAGUE, "--").length, 0);
});

test("Enter never swaps a locked champion for a lookalike", () => {
  const open = (name: string) => name !== "Vi";
  assert.equal(bestOpen(matches(LEAGUE, "Vi"), open), null);
  assert.equal(bestOpen(matches(LEAGUE, "vie"), open), "Viego");
});

test("a pasted list reads commas and new lines and reports what it can't find", () => {
  assert.deepEqual(readNames(LEAGUE, "Ahri, lee sin\nK'Sante; Nobody"), { names: ["Ahri", "Lee Sin", "K'Sante"], unknown: ["Nobody"] });
  assert.deepEqual(readNames(LEAGUE, "Ahri, Azir, Ahri").names, ["Ahri", "Azir"]);
});

test("a pool nobody entered is unknown, never zero", () => {
  const series = play(own({ earlier: [], pools: { teamA: { ...EMPTY_POOLS, MID: ["Ahri", "Azir"] }, teamB: EMPTY_POOLS } }), BANS);
  const v = look(series);
  assert.equal(resultLine(v), "G2: 2 left so far");
  const other = look(play(pinLine(series), ["Ahri"]));
  const { body } = buildDossier(other.room, other.current, other.lines.slice(1));
  assert.match(body, /<th>Mid<\/th><td>Azir<\/td><td><em>not entered<\/em><\/td>/);
  assert.match(body, /<th>Top<\/th><td><em>not entered<\/em><\/td>/);
  assert.match(body, /Harbor Nine comfort picks<\/th><td>Not entered<\/td><td>Not entered<\/td>/);
  assert.doesNotMatch(body, /none left|\b0 left/);
  const spent = look(own({ pools: { teamA: { ...EMPTY_POOLS, MID: ["Azir"] }, teamB: EMPTY_POOLS } }));
  assert.match(buildDossier(spent.room, spent.current).body, /<th>Mid<\/th><td><em>none left<\/em>/);
  const theirs = look(own({ earlier: [], pools: { teamA: EMPTY_POOLS, teamB: { ...EMPTY_POOLS, MID: ["Ahri", "Azir"] } } }));
  assert.equal(resultLine(theirs), "G2: opponent 2 left so far");
});

const decider = () => {
  const [one, two] = EARLIER;
  return own({ earlier: [one, two,
    { side: "blue", winner: "blue", picksA: ["Sion", "Zac", "Zoe", "Varus", "Nami"], picksB: ["Teemo", "Rammus", "Zed", "Draven", "Sona"] },
    { side: "blue", winner: "red", picksA: ["Kled", "Elise", "Lux", "Sivir", "Lulu"], picksB: ["Olaf", "Shaco", "Veigar", "Twitch", "Janna"] }] });
};

test("a Game 5 dossier compares today's comfort when there is no next game", () => {
  const bans = play(decider(), ["Akali", "Fiora", "Yuumi", "Quinn", "Ivern", "Bard"]);
  const v = look(applyAction(pinLine(applyAction(bans, "Garen")), "Nocturne"));
  const compared = look({ ...pinLine(applyAction(bans, "Garen")), game: applyAction(bans, "Aatrox").game });
  const { body } = buildDossier(compared.room, compared.current, compared.lines.slice(1));
  const cost = body.match(/<section data-field="cost">.*?<\/section>/s)![0];
  assert.match(cost, /<h3>Comfort today<\/h3>/);
  assert.match(cost, /Game 5 · River City comfort picks<\/th><td>1 of 1<\/td><td>0 of 1, outside it: Garen<\/td>/);
  assert.match(cost, /Game 5 · Harbor Nine comfort picks<\/th><td>No picks yet<\/td>/);
  assert.equal(resultLine(v), "Today: 0/1 comfort · Last game");
});

test("reviewing an early game of a finished series keeps the final score in the series status", () => {
  let series = decider();
  const five = LEAGUE.champions.map((c) => c.name).filter((name) => !vault(series).has(name)).slice(0, 20);
  series = lockGame(play(series, five), series.teamA);
  const v = look(series, 1);
  assert.deepEqual([v.room.tally, seriesStatus(v.series)], [[1, 0], "Series complete · 3–2"]);
});

test("a coach can start at Game 3 with the score and every earlier pick locked", () => {
  const series = own();
  assert.deepEqual([series.game?.number, score(series), vault(series).size], [3, [1, 1], 20]);
  assert.throws(() => applyAction(series, "Azir"), /Fearless-locked/);
  assert.equal(applyAction(series, "Ahri").game?.actions[0].champion, "Ahri");
  assert.throws(() => applyAction(series, "Vantor"), /unknown champion/);
  assert.throws(() => applyAction(STARTER_SERIES, "Ahri"), /Unknown/);
  const first = look(series, 1);
  assert.deepEqual([first.room.tally, first.room.picksOnly, first.canReopen], [[1, 0], true, false]);
  assert.equal(look(series).canReopen, false);
});

test("earlier games are refused with a reason a coach can fix", () => {
  const [one, two] = EARLIER;
  assert.throws(() => own({ earlier: [{ ...one, picksA: one.picksA.slice(1) }] }), /^Error: Game 1: River City needs 5 picks, has 4$/);
  assert.throws(() => own({ earlier: [one, { ...two, picksA: ["Gnar", ...two.picksA.slice(1)] }] }), /Game 2: Gnar was already picked in an earlier game/);
  assert.throws(() => own({ earlier: [{ ...one, picksB: ["Gnar", ...one.picksB.slice(1)] }] }), /Gnar is entered twice/);
  const wins = [["Sion", "Zac", "Zoe", "Varus", "Nami"], ["Teemo", "Rammus", "Zed", "Draven", "Sona"]];
  assert.throws(() => own({ earlier: [one, { ...two, winner: "red" }, { side: "blue", winner: "blue", picksA: wins[0], picksB: wins[1] }] }), /three wins/);
});

test("comfort means the pool the coach entered, and an unentered role judges nothing", () => {
  const series = play(own(), [...BANS, "Aatrox", "Nocturne", "Yasuo", "Garen", "Ahri"]);
  const v = look(series);
  assert.equal(resultLine(v), "Today: 2/3 comfort · G4: 4 vs 2 left so far");
  const marks = Object.fromEntries(v.current.actions.filter((a) => a.kind === "pick").map((a) => [a.champion, offComfort(v.room, a)]));
  assert.deepEqual(marks, { Aatrox: null, Nocturne: null, Yasuo: "Not in pool", Garen: "Not in pool", Ahri: null });
  const bare = look(play(own({ pools: { teamA: { ...EMPTY_POOLS, MID: MINE.MID }, teamB: EMPTY_POOLS } }), [...BANS, "Aatrox"]));
  assert.equal(offComfort(bare.room, bare.current.actions[6]), null);
  assert.equal(resultLine(look(own({ pools: { teamA: EMPTY_POOLS, teamB: EMPTY_POOLS } }))), "No comfort pools entered");
});

test("a flexed champion lands in the role whose pool holds it", () => {
  const flexed = own({ earlier: [], pools: { teamA: { ...MINE, SUP: ["Pantheon"] }, teamB: THEIRS } });
  assert.equal(play(flexed, [...BANS, "Pantheon"]).game?.actions.at(-1)?.role satisfies Role | undefined, "SUP");
});

test("a coach's own series never carries an invented number, on the board or in the dossier", () => {
  let series = play(own(), [...BANS, "Aatrox", "Nocturne"]);
  series = applyAction(pinLine(series), "Aurora");
  const v = look(series);
  assert.equal(v.room.record, null);
  for (const line of v.lines) {
    assert.deepEqual([line.macro, line.projection.response, line.refusals], [null, [], []]);
    assert.equal(line.projection.actions.length, line.actions.length, "no projected picks");
  }
  for (const [view, others] of [[v, v.lines.slice(1)], [look(series, 1), []]] as const) {
    const { document, body } = buildDossier(view.room, view.current, [...others]);
    assert.ok(body.includes("River City vs Harbor Nine") && body.includes(RIOT_NOTICE));
    assert.doesNotMatch(body, /\d%|dragon|gold|invented|simulated|projected|roster|Cirrus|Halcyon/i);
    assert.match(document, /<title>WARGRAPH series prep/);
  }
  const { body } = buildDossier(v.room, v.current);
  for (const name of comfortLeft(v.current.pools.next, "us")) assert.ok(body.includes(name.replace(/[&']/g, (c) => `&#${c.charCodeAt(0)};`)), name);
});

test("a whole series drafted from Game 3 shares and reopens exactly", () => {
  let series = pinLine(play(own(), BANS));
  const rest = ["Aatrox", "Nocturne", "Aurora", "Lee Sin", "Ahri", "Zeri", "Sett", "Bard", "Lulu", "Zac", "Milio", "Ezreal", "Rakan", "Sion"];
  series = play(series, rest);
  series = lockGame(series, series.teamA);
  for (const s of [own(), series, undoAction(applyAction(own(), "Nidalee"))]) {
    const link = decodeLink(new URL(encodeLink(s, {}), "https://example.org").hash);
    assert.ok(link.ok, link.ok ? "" : link.reason);
    assert.deepEqual(link.series, s);
  }
  assert.deepEqual([score(series), series.game?.number, vault(series).size], [[2, 1], 4, 30]);
  const hash = encodeLink(series);
  for (const bad of [hash.replace("Ahri", "Karma"), hash.replace("poolA=", "poolA=Zed-"), hash.replace("earlier=blue.blue", "earlier=blue.red"), hash.replace("Aatrox-TOP", "Azir-TOP")]) {
    assert.equal(decodeLink(bad).ok, false);
  }
});

test("teams and pools can be corrected mid-draft without touching the draft", () => {
  const series = play(own(), BANS);
  const fixed = editOwnTeams(series, { nameA: "  River City Blue ", nameB: "Harbor Nine", pools: { teamA: { ...MINE, TOP: ["Garen"] }, teamB: THEIRS } });
  assert.deepEqual([fixed.nameA, fixed.game, fixed.finishedGames], ["River City Blue", series.game, series.finishedGames]);
  assert.deepEqual(look(fixed).current.pools.next?.cells.TOP.us, ["Garen"]);
  assert.throws(() => editOwnTeams(series, { pools: { teamA: { ...MINE, TOP: ["Nobody"] }, teamB: THEIRS } }), /Nobody is not a champion/);
  assert.throws(() => editOwnTeams(STARTER_SERIES, { pools: { teamA: MINE, teamB: THEIRS } }), /own series/);
});

test("a flex move trades roles only on the same team, surviving links, pins and the game lock", () => {
  const names = [...BANS, "Aatrox", "Syndra", "Hwei", "Garen", "Ahri", "Zeri", "Sett", "Bard", "Lulu", "Zac", "Milio", "Ezreal", "Rakan", "Sion"];
  const partial = play(own(), names.slice(0, 8));
  const moved = movePick(partial, 7, "SUP");
  assert.equal(moved.game!.actions[7].role, "SUP");
  assert.throws(() => movePick(partial, 0, "SUP"));
  const full = pinLine(play(partial, names.slice(8)));
  const switched = movePick(full, 8, "MID");
  const read = decodeLink(encodeLink(lockGame(switched, switched.teamA)));
  assert.ok(read.ok);
  const locked = read.series.finishedGames[2];
  assert.deepEqual(locked.actions.map((a) => a.champion), names);
  assert.deepEqual(locked.pinnedLines![0].actions, full.game!.actions);
  assert.deepEqual(locked.actions, full.game!.actions.map((a, i) => i === 7 ? { ...a, role: "SUP" } : i === 8 ? { ...a, role: "MID" } : a));
});

test("a cost preview counts a flex once per team, removes it from every affected role, and leaves the draft untouched", () => {
  const pools = { teamA: { ...MINE, SUP: ["Ahri", "Rakan"] }, teamB: { ...THEIRS, MID: ["Ahri", "Aurora"] } };
  const series = play(own({ pools }), BANS);
  const before = encodeLink(series);
  const v = look(series);
  const preview = previewPick(v, "Ahri", "SUP")!;
  assert.equal(encodeLink(series), before);
  assert.deepEqual(preview, look(applyAction(series, "Ahri", "SUP")).current.pools.next);
  for (const team of ["us", "them"] as const) {
    assert.equal(comfortLeft(preview, team).length, comfortLeft(v.current.pools.next, team).length - 1);
    for (const role of ROLES) assert.ok(!preview.cells[role][team].includes("Ahri"));
  }
  assert.equal(previewPick(look(own()), "Ahri"), null);
  assert.equal(previewPick(look(play(decider(), ["Akali", "Fiora", "Yuumi", "Quinn", "Ivern", "Bard"])), "Ahri"), null);
  assert.equal(previewPick({ ...v, editable: false }, "Ahri"), null);
});

test("the last step settles a ceiling and shorter pins never earn a gain in either direction", () => {
  const almost = play(own(), [...BANS, "Aatrox", "Nocturne", "Yasuo", "Garen", "Ahri", "Zeri", "Sett", "Bard", "Lulu", "Zac", "Milio", "Ezreal", "Rakan"]);
  const { room, current, lines: [, pin] } = look(applyAction(pinLine(almost), "Sion"));
  assert.equal(pin.pools.next?.basis, "so far");
  assert.equal(current.pools.next?.basis, "final");
  assert.equal(look(almost, 1).current.pools.next?.basis, "final");
  for (const [a, b] of [[current, pin], [pin, current]]) {
    const cost = lineCost(room, a, b);
    assert.deepEqual([cost.delta.usLeft, cost.delta.themLeft], [null, null]);
    assert.deepEqual([cost.selected.usSpent, cost.alternative.themLost], [[], []]);
    const { document } = buildDossier(room, a, [b]);
    assert.match(document, /1 step (behind|ahead)/);
    assert.match(document, /left so far/);
    assert.doesNotMatch(document, /spends|loses/);
  }
});
