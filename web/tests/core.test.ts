import assert from "node:assert/strict";
import { test } from "node:test";
import { CHAMPIONS, champ } from "../src/champions.ts";
import { bucketCount, floorCheck, type Unit } from "../src/cohort.ts";
import { checkDraft, checkSeries, DRAFT_ORDER, locksBefore, resolveFirstSelection, selectionHolder, stepSide, type Action, type GameRecord, type Side } from "../src/fearless.ts";
import { THEM, US } from "../src/history.ts";
import { changesFrom, compete, lineText, MAX_CHANGES, PLANNERS } from "../src/planners.ts";
import { predictPick } from "../src/policy.ts";
import { futureGames, SCENARIOS } from "../src/scenario.ts";
import { buildWorld, evaluateBranch, openRoom } from "../src/warroom.ts";

const world = buildWorld();
const [S3, S4] = SCENARIOS;
const room3 = openRoom(world, S3);
const room4 = openRoom(world, S4);
const BRANCHES = S3.branches;
const PRIOR_GAMES = S3.prior;
const CURRENT_GAME_BAN = S3.ban;
const G3 = S3.game;

function draft(firstPick: Side, names: string[]): Action[] {
  return names.map((champion, i) => {
    const kind = DRAFT_ORDER[i].kind;
    return kind === "pick" ? { kind, side: stepSide(i, firstPick), champion, role: champ(champion).role } : { kind, side: stepSide(i, firstPick), champion };
  });
}

const pool = CHAMPIONS.map((c) => c.name);
const game = (number: number, names: string[], winner: Side, extra: Partial<GameRecord> = {}): GameRecord => ({
  number, firstPick: "blue", blueTeam: "A", redTeam: "B", winner, actions: draft("blue", names), ...extra,
});

test("prior picks from both teams lock for later games", () => {
  const g1 = game(1, pool.slice(0, 20), "blue");
  const locks = locksBefore([g1], 2);
  const picks = g1.actions.filter((a) => a.kind === "pick").map((a) => a.champion);
  assert.equal(locks.size, 10);
  assert.ok(picks.every((p) => locks.has(p)));
  assert.ok(g1.actions.some((a) => a.kind === "pick" && a.side === "blue") && g1.actions.some((a) => a.kind === "pick" && a.side === "red"));
  const reuse = [...pool.slice(20, 26), picks[7], ...pool.slice(27, 40)];
  const v = checkDraft(draft("blue", reuse), "blue", locks);
  assert.equal(v.legal, false);
  assert.match(v.reasons.join(), new RegExp(`${picks[7]} is Fearless-locked`));
});

test("current-game bans never carry into the next game", () => {
  const g1 = game(1, pool.slice(0, 20), "blue");
  const bans = g1.actions.filter((a) => a.kind === "ban").map((a) => a.champion);
  const locks = locksBefore([g1], 2);
  assert.ok(bans.every((b) => !locks.has(b)));
  const g2names = [...bans.slice(0, 6).map((_, i) => pool[20 + i]), bans[0], ...pool.slice(27, 40)];
  assert.equal(checkDraft(draft("blue", g2names), "blue", locks).legal, true);
});

test("the hero ban returns as legal in the next game, in both scenarios", () => {
  for (const room of [room3, room4]) {
    const e = evaluateBranch(room, room.scenario.branches[0]);
    const ban = room.scenario.ban;
    const role = champ(ban).role;
    assert.ok(e.projection.actions.some((a) => a.kind === "ban" && a.champion === ban), room.scenario.id);
    assert.ok(e.pools[1].cells[role].us.includes(ban), room.scenario.id);
    assert.ok(!e.pools[0].cells[role].us.includes(ban), room.scenario.id);
  }
});

test("a champion used twice in one game is refused", () => {
  const names = pool.slice(0, 20);
  names[9] = names[2];
  const v = checkDraft(draft("blue", names), "blue", new Set());
  assert.equal(v.legal, false);
  assert.match(v.reasons.join(), /already used in this game/);
});

test("swapped draft actions break the versioned order", () => {
  const actions = draft("red", pool.slice(0, 20));
  [actions[5], actions[6]] = [actions[6], actions[5]];
  assert.equal(checkDraft(actions, "red", new Set()).legal, false);
  const extra: Action[] = [...draft("red", pool.slice(0, 20)), { kind: "pick", side: "red", champion: pool[20], role: "MID" }];
  assert.equal(checkDraft(extra, "red", new Set()).legal, false);
});

test("a Bo5 stops at three wins", () => {
  const fresh = [1, 2, 3, 4].map((n, i) => {
    const bans = pool.slice(60 + i, 70).slice(0, 10);
    const picks = pool.slice(i * 10, i * 10 + 10);
    const names = [...bans.slice(0, 6), ...picks.slice(0, 6), ...bans.slice(6, 10), ...picks.slice(6, 10)];
    return game(n, names, "blue");
  });
  const v = checkSeries(fresh, 5);
  assert.equal(v.legal, false);
  assert.match(v.reasons.join(), /Game 4 is after the series was already decided/);
  assert.equal(checkSeries(fresh.slice(0, 3), 5).legal, true);
});

test("a remade lobby is discarded and locks nothing", () => {
  const remade = game(3, pool.slice(0, 20), "blue", { remade: true });
  const replay = game(3, pool.slice(20, 40), "red");
  const locks = locksBefore([remade, replay], 4);
  assert.ok(pool.slice(0, 20).every((n) => !locks.has(n)));
  assert.ok(replay.actions.filter((a) => a.kind === "pick").every((a) => locks.has(a.champion)));
});

test("First Selection resolves order and side, and flags a double choice", () => {
  const normal = resolveFirstSelection(US, THEM, { team: US, take: "first" }, { team: THEM, take: "blue" });
  assert.deepEqual(normal, { holder: US, firstPick: US, blue: THEM, exception: false });
  const last = resolveFirstSelection(US, THEM, { team: US, take: "last" }, { team: THEM, take: "red" });
  assert.deepEqual(last, { holder: US, firstPick: THEM, blue: US, exception: false });
  assert.equal(resolveFirstSelection(US, THEM, { team: US, take: "first" }, { team: US, take: "red" }).exception, true);
  assert.throws(() => resolveFirstSelection(US, THEM, { team: "Other", take: "first" }, { team: THEM, take: "blue" }));
  assert.equal(selectionHolder(PRIOR_GAMES, 1), null);
  assert.equal(selectionHolder(PRIOR_GAMES, 3), G3.holder);
  assert.equal(selectionHolder(S4.prior, 4), S4.game.holder);
});

test("both scenarios and every branch are legal Fearless drafts", () => {
  assert.equal(checkSeries(PRIOR_GAMES, 5).legal, true);
  assert.equal(locksBefore(PRIOR_GAMES, 3).size, 20);
  assert.equal(checkSeries(S4.prior, 5).legal, true);
  assert.equal(locksBefore(S4.prior, 4).size, 30);
  for (const room of [room3, room4]) {
    assert.equal(checkDraft(room.scenario.game.actions, room.scenario.game.firstPick, room.locks).legal, true, room.scenario.id);
    for (const b of room.scenario.branches) assert.equal(evaluateBranch(room, b).projection.verdict.legal, true, `${room.scenario.id}/${b.id}`);
  }
});

test("Game 5 is only ever conditional, and Game 4 is guaranteed only at 1–1", () => {
  assert.deepEqual(futureGames(S3), [{ number: 4, conditional: false }, { number: 5, conditional: true }]);
  assert.deepEqual(futureGames(S4), [{ number: 5, conditional: true }]);
});

const units = (n: number, opts: { series?: number; opponents?: number; minority?: number; heavy?: number } = {}): Unit[] => {
  const series = opts.series ?? 20;
  const opponents = opts.opponents ?? 6;
  const minority = opts.minority ?? 10;
  return Array.from({ length: n }, (_, i) => ({
    key: `g${i}`,
    series: opts.heavy && i < opts.heavy ? "S-heavy" : `S${i % series}`,
    opponent: `T${i % opponents}`,
    outcome: i < minority ? "neither" : i % 2 ? "red" : "blue",
  }));
};

test("release floor boundaries: 49/50 games, 11/12 series, 3/4 opponents", () => {
  assert.equal(floorCheck(units(49), ["blue", "red", "neither"]).games, false);
  assert.equal(floorCheck(units(50), ["blue", "red", "neither"]).games, true);
  assert.equal(floorCheck(units(120, { series: 11 }), ["blue", "red", "neither"]).series, false);
  assert.equal(floorCheck(units(120, { series: 12 }), ["blue", "red", "neither"]).series, true);
  assert.equal(floorCheck(units(120, { opponents: 3 }), ["blue", "red", "neither"]).opponents, false);
  assert.equal(floorCheck(units(120, { opponents: 4 }), ["blue", "red", "neither"]).opponents, true);
});

test("release floor boundaries: 10% vs >10% series share and 4/5 minority", () => {
  assert.equal(floorCheck(units(100, { series: 50, heavy: 10 }), ["blue", "red", "neither"]).dominance, true);
  assert.equal(floorCheck(units(100, { series: 50, heavy: 11 }), ["blue", "red", "neither"]).dominance, false);
  assert.equal(floorCheck(units(100, { minority: 4 }), ["blue", "red", "neither"]).outcomes, false);
  assert.equal(floorCheck(units(100, { minority: 5 }), ["blue", "red", "neither"]).outcomes, true);
  const dup = units(60);
  dup[1] = { ...dup[1], key: dup[0].key };
  assert.equal(floorCheck(dup, ["blue", "red", "neither"]).pass, false);
  assert.equal(bucketCount(49), "25–49");
});

test("off-support branch has no macro number or gold curve and carries refusal reasons", () => {
  for (const room of [room3, room4]) {
    const id = room.scenario.id;
    const c = evaluateBranch(room, room.scenario.branches.find((b) => b.id === "c")!);
    assert.equal(c.supported, false, id);
    assert.ok(c.refusals.length > 0, id);
    const a = evaluateBranch(room, room.scenario.branches[0]);
    const b = evaluateBranch(room, room.scenario.branches[1]);
    assert.ok(a.supported && b.supported, id);
    assert.ok(a.macro.gold && b.macro.gold, id);
    assert.notDeepEqual(a.macro.bands, b.macro.bands, id);
    assert.notDeepEqual(a.macro.gold, b.macro.gold, id);
    assert.notDeepEqual(a.projection.response.map((x) => x.champion), b.projection.response.map((x) => x.champion), id);
    assert.notDeepEqual(a.pools[1], b.pools[1], id);
  }
  const offMacro = evaluateBranch(room3, BRANCHES.find((b) => b.id === "c")!).macro;
  assert.equal(offMacro.bands, null);
  assert.equal(offMacro.gold, null);
});

test("strategists are deterministic, distinct, capped at two changes, and the referee scores and refuses", () => {
  for (const room of [room3, room4]) {
    for (const branch of room.scenario.branches) {
      const id = `${room.scenario.id}/${branch.id}`;
      const coach = evaluateBranch(room, branch).projection.line;
      const first = compete(room, coach);
      const again = compete(room, coach);
      assert.deepEqual(first.map((j) => lineText(j.line)), again.map((j) => lineText(j.line)), id);
      assert.equal(new Set(first.map((j) => lineText(j.line))).size, PLANNERS.length, id);
      assert.ok(first.some((j) => j.status === "scored"), id);
      assert.ok(first.some((j) => j.status === "refused"), id);
      const prep = first.find((j) => j.call === "prep")!;
      assert.notEqual(lineText(prep.line), lineText(coach), id);
      for (const j of first) {
        assert.equal(j.projection.verdict.legal, true, id);
        assert.ok(changesFrom(j.line, coach) <= MAX_CHANGES, id);
      }
    }
  }
});

test("Scaling Teamfight adapts its proposal to every branch instead of repeating one static line", () => {
  for (const room of [room3, room4]) {
    const lines = room.scenario.branches.map((b) => {
      const coach = evaluateBranch(room, b).projection.line;
      return lineText(compete(room, coach).find((j) => j.spec.id === "scaling")!.line);
    });
    assert.equal(new Set(lines).size, room.scenario.branches.length, `${room.scenario.id}: ${lines.join(" / ")}`);
  }
});

test("opponent policy only proposes legal champions in open roles", () => {
  const locked = locksBefore(PRIOR_GAMES, 3);
  const used = new Set(G3.actions.map((a) => a.champion));
  const ranked = predictPick(world.policy, { team: THEM, side: "blue", patch: "6.07", actions: G3.actions, legal: (n) => !locked.has(n) && !used.has(n) });
  assert.ok(ranked.length > 5);
  for (const c of ranked) {
    assert.ok(!locked.has(c.champion) && !used.has(c.champion));
    assert.ok(!["JNG", "BOT"].includes(c.role));
  }
  assert.ok(Math.abs(ranked.reduce((s, c) => s + c.p, 0) - 1) < 1e-9);
});
