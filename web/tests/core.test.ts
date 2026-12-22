import assert from "node:assert/strict";
import { test } from "node:test";
import { CHAMPIONS, EXAMPLE, ROLES, champ } from "../src/champions.ts";
import { bucketCount, floorCheck, type Unit } from "../src/cohort.ts";
import { checkDraft, checkSeries, DRAFT_ORDER, locksBefore, stepSide, type Action, type GameRecord, type Side } from "../src/fearless.ts";
import { STARTER_SERIES, autoDraftRemaining, lockGame, restoreLine } from "../src/series.ts";
import { predictPick } from "../src/policy.ts";
import { activeGame, futureGames } from "../src/scenario.ts";
import { buildWorld, evaluateLine, openRoom } from "../src/warroom.ts";

const world = buildWorld();
const S3 = STARTER_SERIES;
const { teamA: US, teamB: THEM, finishedGames: PRIOR_GAMES } = S3;
const G3 = activeGame(S3);
const S4 = lockGame(autoDraftRemaining(restoreLine(S3, "A"), world), US);
const room3 = openRoom(world, S3);

function draft(firstPick: Side, names: string[]): Action[] {
  const count = { red: 0, blue: 0 };
  return names.map((champion, i) => {
    const kind = DRAFT_ORDER[i].kind;
    const side = stepSide(i, firstPick);
    return kind === "pick" ? { kind, side, champion, role: ROLES[count[side]++] } : { kind, side, champion };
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
  const v = checkDraft(draft("blue", reuse), "blue", locks, EXAMPLE);
  assert.equal(v.legal, false);
  assert.match(v.reasons.join(), new RegExp(`${picks[7]} is Fearless-locked`));
});

test("current-game bans never carry into the next game", () => {
  const g1 = game(1, pool.slice(0, 20), "blue");
  const bans = g1.actions.filter((a) => a.kind === "ban").map((a) => a.champion);
  const locks = locksBefore([g1], 2);
  assert.ok(bans.every((b) => !locks.has(b)));
  const g2names = [...bans.slice(0, 6).map((_, i) => pool[20 + i]), bans[0], ...pool.slice(27, 40)];
  assert.equal(checkDraft(draft("blue", g2names), "blue", locks, EXAMPLE).legal, true);
});

test("an in-game ban leaves the current pool and returns to the next pool for every starter line", () => {
  for (const line of S3.pinnedLines) {
    const e = evaluateLine(room3, line);
    const role = champ("Gloam").role;
    assert.ok(e.actions.some((a) => a.kind === "ban" && a.champion === "Gloam"));
    assert.ok(e.pools.next!.cells[role].us.includes("Gloam"));
    assert.ok(!e.pools.now.cells[role].us.includes("Gloam"));
  }
});

test("a champion used twice in one game is refused", () => {
  const names = pool.slice(0, 20);
  names[9] = names[2];
  const v = checkDraft(draft("blue", names), "blue", new Set(), EXAMPLE);
  assert.equal(v.legal, false);
  assert.match(v.reasons.join(), /already used in this game/);
});

test("swapped draft actions break the versioned order", () => {
  const actions = draft("red", pool.slice(0, 20));
  [actions[5], actions[6]] = [actions[6], actions[5]];
  assert.equal(checkDraft(actions, "red", new Set(), EXAMPLE).legal, false);
  const extra: Action[] = [...draft("red", pool.slice(0, 20)), { kind: "pick", side: "red", champion: pool[20], role: "MID" }];
  assert.equal(checkDraft(extra, "red", new Set(), EXAMPLE).legal, false);
});

test("a Bo5 stops at three wins", () => {
  const fresh = [1, 2, 3, 4].map((n, i) => {
    const bans = pool.slice(60, 70);
    const picks = pool.slice(i * 10, i * 10 + 10);
    const names = [...bans.slice(0, 6), ...picks.slice(0, 6), ...bans.slice(6, 10), ...picks.slice(6, 10)];
    return game(n, names, "blue");
  });
  const v = checkSeries(fresh, 5, EXAMPLE);
  assert.equal(v.legal, false);
  assert.match(v.reasons.join(), /Game 4 is after the series was already decided/);
  assert.equal(checkSeries(fresh.slice(0, 3), 5, EXAMPLE).legal, true);
});

test("a remade lobby is discarded and locks nothing", () => {
  const remade = game(3, pool.slice(0, 20), "blue", { remade: true });
  const replay = game(3, pool.slice(20, 40), "red");
  const locks = locksBefore([remade, replay], 4);
  assert.ok(pool.slice(0, 20).every((n) => !locks.has(n)));
  assert.ok(replay.actions.filter((a) => a.kind === "pick").every((a) => locks.has(a.champion)));
});

test("the complete history and the active game share the same draft order and role rules", () => {
  for (const { actions, firstPick } of world.history.games) {
    assert.deepEqual(checkDraft(actions, firstPick, new Set(), EXAMPLE).reasons, []);
  }
  assert.deepEqual(checkSeries(S4.finishedGames, 5, EXAMPLE).reasons, []);
  assert.equal(locksBefore(S4.finishedGames, 4).size, 30);
  assert.equal(checkDraft(G3.actions, G3.firstPick, room3.locks, EXAMPLE).legal, true);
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
