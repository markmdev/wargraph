import library from "../public/library.json" with { type: "json" };
import { scout, replay } from "../src/library.ts";
import { counts, excludedFor, options, score, finish } from "../src/series.ts";

let picks = 0;
let newPicks = 0;
for (const date of [...new Set(library.records.map((g) => g.date))]) {
  const data = scout(library, date);
  for (const row of library.records.filter((g) => g.date === date && g.number >= 3))
    for (const team of row.teams) {
      team.players.forEach((name, i) => {
        const games = data.history(name);
        if (games.reduce((sum, c) => sum + c.games, 0) < 15) return;
        picks++;
        if (!games.some((c) => c.champion === team.picks[i])) newPicks++;
      });
    }
}
console.log("New champions among later picks with 15+ earlier games", newPicks, "of", picks);
for (const record of library.featured.replay) {
  const s = replay(library, record.number);
  const left = counts(s, excludedFor(s));
  console.log(
    "Before game",
    record.number,
    left,
    left.map((team) => team.reduce((a, b) => a + b, 0)),
  );
  if (record.number === 5) {
    for (const i of [2, 6]) {
      const turn = replay(library, 5, i);
      const champion = record.actions[i].champion;
      console.log(champion, options(turn).find((c) => c.name === champion).losses);
    }
  }
  const full = replay(library, record.number, record.actions.length);
  finish(full, record.winner);
  console.log("Score", score(full));
}
const data = scout(library);
for (const n of [0, 1, 2, 3, 4, 5]) {
  const { games, picks, bans } = data.tendencies("FlyQuest", n);
  console.log(n ? "Game " + n : "Season", games, "games", "Picks", picks.slice(0, 4), "Bans", bans.slice(0, 4));
}
