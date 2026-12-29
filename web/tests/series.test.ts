import test from "node:test";
import assert from "node:assert/strict";
import { readNames, matches } from "../src/search.ts";
import { LEAGUE } from "../src/league.ts";
import { ROLES } from "../src/champions.ts";
import {
  newSeries,
  blankPlayer,
  play,
  current,
  finish,
  done,
  score,
  reopen,
  parseSeries,
  addEarlier,
  options,
  counts,
  conflicts,
  setKeep,
  excludedFor,
  turn,
} from "../src/series.ts";
import { scout } from "../src/library.ts";
import { decode, encode } from "../src/links.ts";

const team = (name: string) => ({ name, players: ROLES.map((r) => blankPlayer(name + r)) });
const make = (best: 3 | 5 = 5) => newSeries(team("North"), team("South"), best);
const champions = LEAGUE.champions.map((c) => c.name);
function fill(s: ReturnType<typeof make>) {
  for (const c of champions) {
    if (!turn(current(s))) break;
    if (!excludedFor(s).has(c)) play(s, c);
  }
}
for (const best of [3, 5] as const)
  for (const sweep of [true, false]) {
    test("best of " + best + " stops on the deciding win, sweep " + sweep, () => {
      const s = make(best);
      const n = sweep ? Math.ceil(best / 2) : best;
      for (let i = 0; i < n; i++) {
        assert(!done(s));
        fill(s);
        finish(s, i % 2 && !sweep ? "red" : "blue");
        assert.deepEqual(decode(encode(s)), s);
      }
      assert.equal(s.games.length, n);
      assert(done(s));
      assert.throws(() => finish(s, "red"));
      assert.throws(() => play(s, "Vi"));
      assert.equal(score(s)[0], Math.ceil(best / 2));
      reopen(s, n - 1);
      assert(!done(s));
      finish(s, "blue");
      assert(done(s));
    });
  }
test("bans reset, every pick locks globally and earlier results use team identity across sides", () => {
  const s = make();
  const rows = [champions.slice(0, 5), champions.slice(5, 10)];
  addEarlier(s, rows, 0, 1);
  assert.deepEqual(score(s), [1, 0]);
  for (const c of rows.flat()) assert.throws(() => play(s, c));
  play(s, "Vi");
  assert.throws(() => play(s, "Vi"));
  assert.throws(() => finish(s, "blue"));
  fill(s);
  finish(s, "red");
  assert.deepEqual(score(s), [1, 1]);
  play(s, "Vi");
  assert.throws(() => addEarlier(s, rows, 1));
});
test("a draft with red picking first follows the full pro order independently of blue side", () => {
  const s = make();
  current(s).firstPick = "red";
  fill(s);
  const steps = current(s).actions.map((a) => a.side[0] + a.kind[0]);
  assert.deepEqual(steps, "rb bb rb bb rb bb rp bp bp rp rp bp bb rb bb rb bp rp rp bp".split(" "));
});
test("duplicate roles, extra games, reused champions, and malformed imported plans are refused", () => {
  const s = make(3);
  assert.throws(() => addEarlier(s, [champions.slice(0, 5), champions.slice(0, 5)], 1));
  fill(s);
  const copy = structuredClone(s);
  current(copy).actions[9].role = current(copy).actions[6].role;
  assert.throws(() => parseSeries(copy));
  finish(s, "blue");
  current(s).actions.push({ kind: "ban", side: "blue", champion: champions[6] });
  assert.throws(() => parseSeries(s));
  current(s).actions = [];
  fill(s);
  finish(s, "blue");
  s.games.push(structuredClone(current(s)));
  assert.throws(() => parseSeries(s));
});
test("known pools can empty, unknown pools remain unknown, and a flex hits both roles", () => {
  const s = make();
  s.teams[1].players[0].regulars = ["Vi", "Gnar"];
  s.teams[1].players[1].added = ["Vi"];
  s.teams[0].players[2].regulars = ["Vi", "Zoe"];
  s.teams[0].players[2].removed = ["Vi"];
  assert.deepEqual(options(s)[0].losses, [
    [],
    [
      { role: "TOP", left: 2 },
      { role: "JNG", left: 1 },
    ],
  ]);
  assert.deepEqual(counts(s, new Set(["Vi"]))[1], [1, 0, null, null, null]);
  assert.equal(options(s).length, LEAGUE.champions.length);
});
test("future plans survive a temporary ban but either team's earlier pick conflicts", () => {
  for (const team of [0, 1]) {
    const s = make();
    setKeep(s, { role: "TOP", champion: "Vi", game: 3 });
    assert.throws(() => setKeep(s, { role: "BOT", champion: "Vi", game: 4 }));
    play(s, "Vi");
    assert(!conflicts(s, s.keeps[0]));
    fill(s);
    finish(s, "blue");
    for (const c of champions.slice(20, 26 + team)) play(s, c);
    play(s, "Vi");
    assert.equal(conflicts(s, s.keeps[0])?.team, s.teams[team].name);
  }
});
test("exact champion names win over partial matches and pasted typos stay unmatched", () => {
  assert.equal(matches(LEAGUE, "vi")[0].champion.name, "Vi");
  assert.deepEqual(readNames(LEAGUE, "Vi, Lee Sin, Cho'Gath, Orriana, Vik"), {
    names: ["Vi", "Lee Sin", "Cho'Gath"],
    unknown: ["Orriana", "Vik"],
  });
});
test("links from the previous encoder recover pools, earlier wins, assignments and saved drafts", () => {
  const link =
    "#series=1.yours.theirs&nameA=A+%26+B&nameB=Opponent&poolA=Gnar-Vi....&poolB=..Azir..&earlier=red.blue.Gwen-Nidalee-Orianna-Jhin-Bard.Vayne-LeeSin-Zoe-Ashe-Zyra&draft=red.blue.blue-Gnar&pin=blue-Gnar&line=A&check=1psvg80";
  const s = decode(link);
  assert.equal(s.teams[0].name, "A & B");
  assert.deepEqual(s.teams[0].players[0].regulars, ["Gnar", "Vi"]);
  assert.deepEqual(score(s), [0, 1]);
  assert.equal(current(s).redTeam, "0");
  assert.equal(current(s).drafts[0][0].champion, "Gnar");
  assert.throws(() => decode(link.replace("Azir", "Vi")));
  const copy = encode(s);
  assert.deepEqual(decode(copy), s);
  assert.throws(() => decode(copy.slice(0, -2)));
});
test("player records follow substitutions, cutoff excludes the current series, tendency denominators count games", () => {
  const records = Array.from({ length: 6 }, (_, i) => ({
    date: "2026-03-0" + (i + 1),
    number: (i % 3) + 1,
    teams: [
      {
        name: i === 5 ? "South" : "North",
        players: ["Top", "Jungle", "Mid", "Bot", "Support"],
        picks: [i === 5 ? "Gnar" : "Vi", "Elise", "Ahri", "Jhin", "Bard"],
        bans: i % 3 === 2 ? ["Azir"] : ["Jax"],
      },
    ],
  }));
  const lib = { records, featured: { replay: [], date: "", names: [], starters: [] } };
  const a = scout(lib, "2026-03-06");
  assert.equal(a.history("Top")[0].games, 5);
  assert.equal(a.history("Top")[0].last, "2026-03-05");
  assert.equal(a.history("Top").length, 1);
  assert.deepEqual(a.tendencies("North", 3).bans, [{ name: "Azir", count: 1 }]);
  assert.equal(a.tendencies("North", 3).games, 1);
  assert.deepEqual(scout(lib).team("South").players[0].regulars, ["Vi"]);
});
test("an unused keep expires after a win, while a pick remains unavailable to both sides", () => {
  for (const ban of [false, true]) {
    const s = make();
    setKeep(s, { game: 1, role: "SUP", champion: "Rakan" });
    if (ban) play(s, "Rakan");
    fill(s);
    const used = current(s).actions[6].champion;
    finish(s, "blue");
    const saved = decode(encode(s));
    setKeep(saved, { game: 3, role: "SUP", champion: "Rakan" });
    assert.deepEqual(decode(encode(saved)).keeps, [{ game: 3, role: "SUP", champion: "Rakan" }]);
    assert.throws(() => setKeep(saved, { game: 4, role: "BOT", champion: "Rakan" }));
    assert.throws(() => setKeep(saved, { game: 4, role: "MID", champion: used }));
  }
});
test("ban turns count current-game bans in option losses, while pick turns keep them for next game", () => {
  const s = make();
  s.teams[1].players[0].regulars = ["Vi", "Gnar"];
  play(s, "Vi");
  assert.deepEqual(options(s).find((c) => c.name === "Gnar")?.losses[1], [{ role: "TOP", left: 1 }]);
  for (const c of champions.filter((n) => n !== "Vi" && n !== "Gnar").slice(0, 5)) play(s, c);
  assert.equal(turn(current(s))?.kind, "pick");
  assert.deepEqual(options(s).find((c) => c.name === "Gnar")?.losses[1], [{ role: "TOP", left: 2 }]);
});
