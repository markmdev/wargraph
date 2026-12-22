import assert from "node:assert/strict";
import { test } from "node:test";
import { CHAMPIONS, EXAMPLE, ROLES, ROLE_LABEL, type Role } from "../src/champions.ts";
import { buildDossier, dragonLabels } from "../src/dossier.ts";
import { checkDraft, checkSeries, legalNow, other, stepAt, type Action } from "../src/fearless.ts";
import { CURRENT_PATCH, TEAMS, teamById } from "../src/history.ts";
import { predictPick } from "../src/policy.ts";
import { activeGame, futureGames, score, seriesTeamName, sideTeam, vault } from "../src/scenario.ts";
import { schematic } from "../src/schematic.ts";
import {
  applyAction, autoDraftGame, autoDraftRemaining, createNewSeries, lockGame, pinLine,
  reopenGame, restoreLine, setAssignment, STARTER_SERIES, undoAction, type SeriesState,
} from "../src/series.ts";
import { buildWorld, COMFORT_GAMES, comfortLeft, evaluateLine, lineCost, openRoom, project, replyBand } from "../src/warroom.ts";

const world = buildWorld();
const starter = STARTER_SERIES;
const fresh = () => createNewSeries({ teamA: "polaris", teamB: "kestrel", firstSide: "red", firstPick: "blue" });
const roomFor = (s: SeriesState) => openRoom(world, s);
const evaluate = (s: SeriesState) => evaluateLine(roomFor(s));
const picks = (actions: readonly Action[]) => actions.filter((a) => a.kind === "pick").map((a) => a.champion);
const sides = ["blue", "red"] as const;
const take = (s: SeriesState, n: number) => project(roomFor(s)).actions.slice(0, n).reduce((state, a) => applyAction(state, a), s);

test("starter opens the original tied Game 3, nine steps in with both previous rosters locked", () => {
  const g = activeGame(starter);
  assert.deepEqual(score(starter), [1, 1]);
  assert.deepEqual([g.number, g.blueTeam, g.redTeam, g.firstPick], [3, "halcyon", "cirrus", "red"]);
  assert.equal(g.actions.map((a) => a.champion).join(" "), "Thicket Gloam Glint Nocta Psalm Dart Rune Dusk Ricochet");
  assert.deepEqual([...vault(starter)], "Corvid Falcon Aether Bolt Anchorite Quarry Basalt Ember Kestrin Mender Iridel Sable Lance Vesper Arbalest Oriel Talus Morrow Cantor Tessera".split(" "));
  assert.deepEqual(starter.pinnedLines.map((l) => l.letter), ["A", "B"]);
  assert.equal(checkSeries(starter.finishedGames, 5, EXAMPLE).legal, true);
});

test("all ordered team pairs can sit on either side with either side drafting first", () => {
  assert.equal(TEAMS.length, 10);
  assert.equal(new Set(TEAMS.map((t) => t.tag)).size, TEAMS.length);
  for (const a of TEAMS) for (const b of TEAMS) {
    if (a === b) continue;
    for (const firstSide of sides) for (const firstPick of sides) {
      const s = createNewSeries({ teamA: a.id, teamB: b.id, firstSide, firstPick });
      assert.deepEqual([score(s), s.finishedGames, s.pinnedLines], [[0, 0], [], []]);
      const g = activeGame(s);
      assert.deepEqual([g.number, g.actions, g.firstPick], [1, [], firstPick]);
      assert.equal(sideTeam(g, firstSide), a);
      assert.equal(sideTeam(g, other(firstSide)), b);
    }
    const s = createNewSeries({ teamA: a.id, teamB: b.id, firstSide: "blue", firstPick: "red" });
    const e = evaluate(s);
    assert.deepEqual(checkDraft(e.projection.actions, "red", new Set(), EXAMPLE).reasons, []);
    assert.deepEqual(e.pools.now.cells.MID, { us: world.pools[a.id].MID, them: world.pools[b.id].MID });
  }
});

test("duplicate teams, unknown teams and invalid sides are rejected", () => {
  const config = { teamA: "polaris", teamB: "polaris", firstSide: "red", firstPick: "blue" } as const;
  assert.throws(() => createNewSeries(config), /different/);
  assert.throws(() => createNewSeries({ ...config, teamB: "__proto__" }), /Unknown/);
  for (const key of ["firstSide", "firstPick"]) assert.throws(() => setAssignment(fresh(), { ...config, [key]: "green" }), /side/);
});

test("side and first pick change independently before play, never underneath a pick or pin", () => {
  const assignment = { firstSide: "blue", firstPick: "red" } as const;
  const s = setAssignment(fresh(), assignment);
  assert.equal(activeGame(s).blueTeam, s.teamA);
  assert.equal(activeGame(applyAction(s, "Greave")).actions[0].side, "red");
  assert.throws(() => setAssignment(applyAction(s, "Greave"), assignment));
  assert.throws(() => setAssignment(pinLine(s), assignment));
});

test("each prefix from 0 through 20 keeps its exact actions and recomputes the next opponent pick from that position", () => {
  for (const firstPick of sides) {
    let s = setAssignment(fresh(), { firstSide: "red", firstPick });
    for (let n = 0; n <= 20; n++) {
      const g = activeGame(s);
      const e = evaluate(s);
      const { actions, response, responseStep } = e.projection;
      assert.equal(actions.length, 20);
      assert.deepEqual(actions.slice(0, n), g.actions);
      assert.deepEqual(checkDraft(actions, firstPick, new Set(), EXAMPLE).reasons, []);
      assert.deepEqual(activeGame(autoDraftRemaining(s, world)).actions, actions);
      const i = actions.findIndex((a, j) => j >= n && a.side === "blue" && a.kind === "pick");
      if (i < 0) {
        assert.deepEqual([responseStep, response], [null, []]);
      } else {
        assert.equal(responseStep, i);
        const before = actions.slice(0, i);
        const ranked = predictPick(world.policy, { team: s.teamB, side: "blue", patch: CURRENT_PATCH, actions: before, legal: legalNow(before, new Set(), EXAMPLE) });
        assert.deepEqual(response.map((a) => a.champion), ranked.slice(0, 5).map((a) => a.champion));
        for (const c of response) {
          assert.ok(!before.some((a) => a.champion === c.champion || (a.side === "blue" && a.role === c.role)));
          assert.equal(c.p === null, (world.played[s.teamB][c.role][c.champion] ?? 0) < COMFORT_GAMES);
        }
      }
      if (n === 20) break;
      const step = stepAt(n, firstPick);
      const choice = CHAMPIONS.find((c) => !g.actions.some((a) => a.champion === c.name) && c.name !== actions[n].champion)!;
      const updated = applyAction(s, choice.name);
      assert.deepEqual(undoAction(updated), s);
      assert.deepEqual(activeGame(updated).actions[n].side, step.side);
      s = updated;
    }
  }
});

test("undoing a ban or a pick restores the exact projection, pools and answer distribution", () => {
  const initial = fresh();
  assert.equal(undoAction(initial), initial);
  for (const [before, champion] of [[initial, "Palisade"], [starter, "Harrow"]] as const) {
    const a = evaluate(before);
    const next = applyAction(before, champion);
    const b = evaluate(next);
    assert.notDeepEqual(a.projection.actions, b.projection.actions);
    assert.notDeepEqual(a.projection.response.map((r) => r.champion), b.projection.response.map((r) => r.champion));
    assert.notDeepEqual(a.pools.now, b.pools.now);
    assert.notDeepEqual(a.pools.next, b.pools.next);
    assert.deepEqual(evaluate(undoAction(next)), a);
  }
});

test("reject unknown, duplicate, banned, already picked, locked, out-of-turn and extra actions before mutating anything", () => {
  const before = structuredClone(starter);
  for (const name of ["Gloam", "Rune", "Ricochet"]) assert.throws(() => applyAction(starter, name), /already used/);
  for (const name of ["Corvid", "Falcon"]) assert.throws(() => applyAction(starter, name), /Fearless-locked/);
  assert.throws(() => applyAction(starter, "Unknown"), /Unknown/);
  assert.throws(() => applyAction(fresh(), "Unknown"), /unknown/);
  assert.throws(() => applyAction(starter, { kind: "ban", side: "red", champion: "Strafe" }), /red pick/);
  assert.throws(() => applyAction(starter, { kind: "pick", side: "blue", champion: "Strafe", role: "BOT" }), /red pick/);
  assert.throws(() => applyAction(starter, "Strafe", "MID"), /already filled/);
  assert.throws(() => applyAction(starter, "Strafe", "XYZ" as Role), /valid role/);
  assert.throws(() => applyAction(fresh(), "Strafe", "BOT"), /ban cannot/);
  const complete = autoDraftGame(starter, world);
  assert.throws(() => applyAction(complete, "Vigil"), /complete/);
  assert.ok(!CHAMPIONS.some((c) => legalNow(activeGame(complete).actions, vault(complete), EXAMPLE)(c.name)));
  assert.deepEqual(starter, before);
});

test("primary, flex and explicit role assignments survive undo and re-projection", () => {
  const draft = applyAction(starter, "Cairn");
  assert.equal(activeGame(draft).actions.at(-1)?.role, "TOP");
  assert.equal(activeGame(applyAction(draft, "Sunder")).actions.at(-1)?.role, "JNG");
  const off = applyAction(starter, "Lantern", "JNG");
  assert.equal(evaluate(off).projection.actions[9].role, "JNG");
  assert.deepEqual(undoAction(off), starter);
});

test("complete games carry ten picks, no bans, through a 3–2 result with independent assignments", () => {
  let s = fresh();
  const gone = new Set<string>();
  for (let i = 1; i <= 5; i++) {
    const g = activeGame(s);
    assert.equal(g.number, i);
    assert.equal(g.actions.length, 0);
    assert.equal(s.pinnedLines.length, 0);
    assert.equal(vault(s).size, (i - 1) * 10);
    assert.deepEqual(vault(s), gone);
    const automatic = autoDraftGame(pinLine(s), world);
    const actions = activeGame(automatic).actions;
    assert.equal(actions.length, 20);
    assert.equal(picks(actions).length, 10);
    assert.ok(actions.every((a) => !gone.has(a.champion)));
    const pools = evaluate(automatic).pools.next;
    const winner = i % 2 ? s.teamB : s.teamA;
    const next = { firstSide: sides[i % 2], firstPick: sides[Math.floor(i / 2) % 2] };
    s = lockGame(automatic, winner, next);
    const game = s.finishedGames.at(-1)!;
    assert.equal(sideTeam(game, game.winner).id, winner);
    assert.deepEqual(game.actions, actions);
    assert.deepEqual(checkSeries(s.finishedGames, 5, EXAMPLE).reasons, []);
    for (const name of picks(actions)) gone.add(name);
    assert.deepEqual(vault(s), gone);
    if (i < 5) {
      assert.equal(sideTeam(activeGame(s), next.firstSide).id, s.teamA);
      assert.equal(activeGame(s).firstPick, next.firstPick);
      assert.deepEqual(evaluate(s).pools.now.cells, pools!.cells);
      const bans = actions.filter((a) => a.kind === "ban");
      for (const ban of bans) assert.ok(applyAction(s, ban.champion));
      assert.throws(() => applyAction(s, picks(actions)[0]), /Fearless/);
    } else {
      assert.equal(pools, null);
    }
  }
  assert.equal(s.game, null);
  assert.deepEqual(score(s), [2, 3]);
  assert.equal(vault(s).size, 50);
  assert.deepEqual(futureGames(s), []);
  assert.throws(() => lockGame(s, s.teamA), /over/);
  assert.throws(() => applyAction(s, "Kite"), /over/);
  assert.throws(() => undoAction(s), /over/);
  assert.throws(() => pinLine(s), /over/);
  assert.throws(() => autoDraftGame(s, world), /over/);
});

test("reopening requires a finished game, even when the first draft is complete", () => {
  for (const s of [fresh(), autoDraftGame(pinLine(fresh()), world)]) {
    assert.throws(() => reopenGame(s), /no finished game/i);
  }
});

test("reopening discards the later draft and pins, restores the original seats and releases only the latest picks", () => {
  const before = structuredClone(starter);
  const reopened = reopenGame(starter);
  const [first, second] = before.finishedGames;
  assert.deepEqual(reopened.finishedGames, [first]);
  assert.deepEqual(reopened.pinnedLines, []);
  assert.deepEqual(score(reopened), [1, 0]);
  assert.deepEqual(vault(reopened), new Set(picks(first.actions)));
  const game = activeGame(reopened);
  assert.deepEqual(game, {
    number: 2, blueTeam: "cirrus", redTeam: "halcyon", firstPick: "red", actions: second.actions,
  });
  const edit = undoAction(reopened);
  assert.throws(() => applyAction(edit, picks(first.actions)[0]), /Fearless/);
  assert.deepEqual(applyAction(edit, second.actions[19]), reopened);
  const firstAgain = reopenGame(reopened);
  assert.equal(activeGame(firstAgain).number, 1);
  assert.equal(vault(firstAgain).size, 0);
  assert.throws(() => reopenGame(firstAgain), /no finished game/i);
  assert.deepEqual(starter, before);
});

for (const length of [4, 5]) {
  test(`reopen a clinched 3–${length - 3} series and correct the winner`, () => {
    let s = starter;
    for (let i = 3; i < length; i++) s = lockGame(autoDraftGame(s, world), i === 3 ? s.teamA : s.teamB);
    const deciding = autoDraftGame(s, world);
    const clinched = lockGame(deciding, s.teamA);
    assert.equal(clinched.game, null);
    assert.deepEqual(score(clinched), [3, length - 3]);
    const reopened = reopenGame(clinched);
    assert.deepEqual(reopened, deciding);
    assert.equal(activeGame(reopened).actions.length, 20);
    assert.equal(vault(reopened).size, (length - 1) * 10);
    assert.deepEqual(lockGame(reopened, s.teamA), clinched);
    const corrected = lockGame(reopened, s.teamB);
    assert.deepEqual(score(corrected), [2, length - 2]);
    assert.deepEqual(vault(corrected), vault(clinched));
    if (length === 4) assert.equal(activeGame(corrected).number, 5);
    else assert.equal(corrected.game, null);
  });
}

test("remaining games are conditional exactly when either team can clinch earlier", () => {
  let s = fresh();
  const flags = (s: SeriesState) => futureGames(s).map((g) => g.conditional);
  assert.deepEqual(flags(s), [false, false, true, true]);
  s = lockGame(autoDraftGame(s, world), s.teamA);
  assert.equal(activeGame(s).firstPick, "blue");
  assert.deepEqual(flags(s), [false, true, true]);
  s = lockGame(autoDraftGame(s, world), s.teamA);
  assert.deepEqual(flags(s), [true, true]);
  const deciding = autoDraftGame(s, world);
  const sweep = lockGame(deciding, s.teamA);
  assert.equal(sweep.game, null);
  assert.deepEqual(score(sweep), [3, 0]);
  assert.deepEqual(flags(sweep), []);
  const four = lockGame(deciding, s.teamB);
  assert.deepEqual(flags(four), [true]);
  assert.equal(lockGame(autoDraftGame(four, world), s.teamA).game, null);
});

test("partial, invalid and unassigned results cannot be recorded", () => {
  assert.throws(() => lockGame(starter, starter.teamA), /20/);
  assert.throws(() => lockGame(take(fresh(), 19), "kestrel"), /20/);
  const full = autoDraftGame(starter, world);
  assert.throws(() => lockGame(full, "northgate"), /Winner/);
  const game = activeGame(full);
  const actions = [...game.actions];
  actions[19] = { ...actions[19], champion: "Rune" };
  assert.throws(() => lockGame({ ...full, game: { ...game, actions } }, full.teamA), /already used/);
});

test("pinning at any step snapshots the prefix, with letters beyond Z and no action alias", () => {
  let s = pinLine(fresh());
  const first = applyAction(s, "Kite");
  s = pinLine(first);
  assert.notEqual(s.pinnedLines[1].actions[0], activeGame(first).actions[0]);
  assert.deepEqual(restoreLine(s, "A").game, fresh().game);
  assert.deepEqual(restoreLine(undoAction(s), "B").game, first.game);
  for (const c of CHAMPIONS.slice(0, 26)) s = pinLine(applyAction(restoreLine(s, "A"), c.name));
  assert.deepEqual(s.pinnedLines.slice(-3).map((l) => l.letter), ["Z", "AA", "AB"]);
  assert.throws(() => restoreLine(s, "missing"), /Unknown/);
  assert.equal(activeGame(restoreLine(s, "AB")).actions[0].champion, CHAMPIONS[25].name);
});

test("lock line A and line B independently and carry exactly the chosen ten into the next game", () => {
  for (const { letter, actions } of starter.pinnedLines) {
    const filled = autoDraftRemaining(restoreLine(starter, letter), world);
    assert.equal(activeGame(filled).actions.length, 20);
    assert.deepEqual(activeGame(filled).actions.slice(0, actions.length), actions);
    const next = lockGame(filled, starter.teamB);
    assert.equal(vault(next).has("Ironvale"), letter === "B");
    assert.equal(vault(next).has("Strafe"), letter === "A");
    assert.deepEqual(vault(next), new Set([...vault(starter), ...picks(activeGame(filled).actions)]));
    assert.deepEqual(next.pinnedLines, []);
    assert.deepEqual(score(next), [1, 2]);
  }
});

test("pinning Harrow and Ironvale computes exact two-team pool changes, first dragon points and earned gold", () => {
  const { game } = starter;
  const base = { ...starter, pinnedLines: [] };
  const a = pinLine(applyAction(applyAction(base, "Harrow"), "Strafe"));
  const b = pinLine(applyAction(applyAction(undoAction(undoAction(a)), "Ironvale"), "Kite"));
  const room = roomFor({ ...b, game });
  const [first, second] = b.pinnedLines.map((l) => evaluateLine(room, l));
  const cost = lineCost(room, second, first);
  assert.ok(first.supported && second.supported);
  assert.deepEqual([cost.game, cost.conditional], [4, false]);
  assert.deepEqual([cost.selected.usLeft.length, cost.alternative.usLeft.length, cost.selected.themLeft.length, cost.alternative.themLeft.length], [16, 16, 13, 15]);
  assert.deepEqual(cost.selected.usSpent, ["Ironvale", "Kite", "Halo"]);
  assert.deepEqual(cost.alternative.usSpent, ["Cairn", "Strafe", "Bulwark"]);
  assert.deepEqual(cost.selected.themLost, ["Kite", "Halo"]);
  assert.deepEqual(cost.alternative.themLost, []);
  assert.deepEqual(cost.delta, { usLeft: 0, themLeft: -2, firstDragonPP: 100 * (46 / 122 - 93 / 162), gold14: -950 });
  assert.deepEqual([cost.selected.dragon, cost.alternative.dragon], [[35, 40], [55, 60]]);
  assert.deepEqual(cost.selected.reply.map((a) => a.champion), ["Obelisk", "Sigil", "Rampart", "Greave", "Quasar"]);
  assert.deepEqual(cost.alternative.reply.map((a) => a.champion), ["Obelisk", "Rampart", "Solace", "Quasar", "Halo"]);
  assert.ok(comfortLeft(first.pools.now, "us").includes("Kite"));
  assert.ok(!comfortLeft(second.pools.now, "us").includes("Kite"));
});

test("a rare pick in a common cohort withholds all macro numbers even on the opponent side", () => {
  const common = autoDraftGame(starter, world);
  const game = activeGame(common);
  const last = game.actions.at(-1)!;
  assert.equal(last.side, "blue");
  assert.equal(last.role, "SUP");
  const thin = applyAction(undoAction(common), "Tether");
  assert.ok((world.played[starter.teamB].SUP.Tether ?? 0) < COMFORT_GAMES);
  const unsupported = evaluate(thin);
  assert.equal(unsupported.macro?.floor.pass, true);
  assert.equal(unsupported.supported, false);
  assert.deepEqual([unsupported.macro?.rates, unsupported.macro?.bands, unsupported.macro?.gold], [null, null, null]);
  assert.match(unsupported.refusals.join(" "), /Only \d+ Halcyon Forge games? on Tether|No Halcyon Forge games on Tether/);
  const cost = lineCost(roomFor(thin), unsupported, evaluate(common));
  assert.deepEqual([cost.selected.dragon, cost.delta.firstDragonPP, cost.delta.gold14], [null, null, null]);
  assert.ok(cost.selected.themLeft.length > 0);
  assert.equal(lockGame(thin, thin.teamA).finishedGames.length, 3);
});

test("a sparse role pairing cannot be endorsed but its actual picks can still be recorded", () => {
  const s = pinLine(applyAction(starter, "Lantern", "JNG"));
  const room = roomFor(s);
  const line = s.pinnedLines.at(-1)!;
  const e = evaluateLine(room, line);
  assert.equal(e.supported, false);
  assert.equal(e.macro?.floor.pass, false);
  assert.deepEqual([e.macro?.rates, e.macro?.bands, e.macro?.gold], [null, null, null]);
  assert.match(e.refusals.join(" "), /No games on Lantern in jungle/);
  assert.ok(vault(lockGame(autoDraftRemaining(s, world), s.teamA)).has("Lantern"));
  const dossier = buildDossier(room, e);
  assert.match(dossier.body, /Not enough games to compare/);
  assert.doesNotMatch(dossier.body, /This cohort|earned gold difference/);
  for (const reason of e.refusals) assert.ok(dossier.body.includes(reason));
});

test("top five answers with sparse samples carry no percentage, including on the last turn", () => {
  const s = undoAction(autoDraftGame(starter, world));
  const e = evaluate(s);
  assert.equal(e.projection.responseStep, 19);
  const thin = e.projection.response.filter((answer) => answer.p === null);
  assert.ok(thin.length > 0);
  assert.ok(thin.every((answer) => /^(No games|Only 1 game|Only \d games)$/.test(replyBand(answer))));
  assert.ok(e.projection.response.some((answer) => replyBand(answer).includes("%")));
  assert.deepEqual(evaluate(autoDraftGame(s, world)).projection.response, []);
});

test("a final game never invents a sixth-game cost", () => {
  let s = starter;
  for (const winner of [s.teamA, s.teamB]) s = lockGame(autoDraftGame(s, world), winner);
  const room = roomFor(s);
  const e = evaluateLine(room);
  assert.equal(room.game.number, 5);
  assert.equal(room.locks.size, 40);
  const other = evaluateLine(room, pinLine(take(s, 1)).pinnedLines[0]);
  const cost = lineCost(room, e, other);
  assert.deepEqual([cost.game, cost.delta.usLeft, cost.delta.themLeft], [null, null, null]);
  assert.doesNotMatch(buildDossier(room, e, [other]).body, /Game 6/);
});

test("schematic and dossier use the real seats, winner-independent names and role pools of a custom matchup", () => {
  for (const s of [fresh(), setAssignment(fresh(), { firstSide: "blue", firstPick: "red" }), starter]) {
    const room = roomFor(s);
    const line = evaluateLine(room);
    const built = buildDossier(room, line, s.pinnedLines.map((l) => evaluateLine(room, l)));
    const blue = teamById(room.game.blueTeam);
    const red = teamById(room.game.redTeam);
    assert.deepEqual(dragonLabels(room), { blue: blue.name + " (blue)", red: red.name + " (red)", neither: "Neither by 14:00" });
    const map = schematic(line.macro, line.macro.rates, room);
    assert.ok(map.indexOf(`>${blue.tag}<`) > 0 && map.indexOf(`>${blue.tag}<`) < map.indexOf(`>${red.tag}<`));
    assert.ok(built.body.includes(teamById(s.teamA).name + " vs " + teamById(s.teamB).name));
    assert.match(built.document, /name="viewport" content="width=device-width, initial-scale=1"/);
    assert.match(built.document, /@media \(max-width:600px\)/);
    const spent = new Set([...s.finishedGames.flatMap((g) => picks(g.actions)), ...picks(line.projection.actions)]);
    const table = built.body.match(/<table class="pools-t">(.*?)<\/table>/s)![1];
    const [header, ...rows] = [...table.matchAll(/<tr>(.*?)<\/tr>/gs)].map((tr) =>
      [...tr[1].matchAll(/<t[hd]>(.*?)<\/t[hd]>/gs)].map((cell) => cell[1].replace(/<[^>]*>/g, "")));
    for (const team of [s.teamA, s.teamB]) {
      const i = header.findIndex((v) => v.endsWith(teamById(team).name));
      assert.ok(i > 0);
      for (const role of ROLES) {
        const expected = world.pools[team][role].filter((name) => !spent.has(name)).join(", ") || "none left";
        assert.equal(rows.find((row) => row[0] === ROLE_LABEL[role])![i], expected);
      }
    }
  }
});

test("the ten-game boundary comes from actual played roles for each team", () => {
  for (const team of TEAMS) {
    const games = world.history.games.filter((g) => g.blueTeam === team.id || g.redTeam === team.id);
    for (const role of ROLES) {
      const counts = new Map<string, number>();
      for (const g of games) {
        const side = g.blueTeam === team.id ? "blue" : "red";
        const name = g.actions.find((a) => a.side === side && a.kind === "pick" && a.role === role)!.champion;
        counts.set(name, (counts.get(name) ?? 0) + 1);
      }
      const expected = CHAMPIONS.filter((c) => (c.role === role || c.flex.includes(role)) && (counts.get(c.name) ?? 0) >= 10);
      assert.deepEqual(new Set(world.pools[team.id][role]), new Set(expected.map((c) => c.name)));
    }
  }
});

test("a fourth game at 2–0 stays conditional in the export without borrowing the game-five sample", () => {
  let s = fresh();
  for (let i = 0; i < 2; i++) s = lockGame(autoDraftGame(s, world), s.teamB);
  const room = roomFor(s);
  const e = evaluateLine(room);
  assert.deepEqual([e.pools.next?.game, e.pools.next?.conditional], [4, true]);
  const doc = buildDossier(room, e).body;
  assert.match(doc, /Game 4 happens only if neither team has three wins/);
  assert.doesNotMatch(doc, /Game 4 will be played|series that reached Game 4/);
});

test("reopening restores this game's complete pin set and keeps it separate from later pins", () => {
  const complete = pinLine(autoDraftGame(starter, world));
  const next = lockGame(complete, starter.teamA);
  assert.deepEqual(next.finishedGames.at(-1)?.pinnedLines, complete.pinnedLines);
  assert.deepEqual(reopenGame(pinLine(next)), complete);
  const deciding = pinLine(autoDraftGame(pinLine(next), world));
  const final = lockGame(deciding, starter.teamA);
  assert.deepEqual(reopenGame(final), deciding);
  assert.deepEqual(reopenGame(reopenGame(final)), complete);
});

test("custom team names are trimmed and capped without changing seats, roster IDs or history", () => {
  const choice = { teamA: "polaris", teamB: "kestrel", firstSide: "red", firstPick: "blue" } as const;
  const label = "Équipe " + "甲".repeat(25);
  const named = createNewSeries({ ...choice, nameA: "  " + label + "123   ", nameB: "   " });
  assert.equal(named.nameA, label);
  assert.equal(seriesTeamName(named, named.teamA), label);
  assert.equal(seriesTeamName(named, named.teamB), teamById(named.teamB).name);
  const swapped = setAssignment(named, { firstSide: "blue", firstPick: "red" });
  assert.equal(seriesTeamName(swapped, activeGame(swapped).blueTeam), label);
  assert.deepEqual(evaluate(named).pools, evaluate(fresh()).pools);
  assert.deepEqual(evaluate(named).projection, evaluate(fresh()).projection);
});
