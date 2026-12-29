import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import games from "../data/lcs_2026_games.json" with { type: "json" };
import drafts from "../data/lcs_2026_drafts.json" with { type: "json" };
import { LEAGUE } from "../src/league.ts";
import { DRAFT_ORDER } from "../src/fearless.ts";
import { ROLES, ROLE_LABEL } from "../src/champions.ts";

const [header, ...lines] = readFileSync(new URL("../data/lcs_2026_players.txt", import.meta.url), "utf8")
  .trimEnd()
  .split("\n");
const columns = header.split("\t");
const players = lines.map((line) => {
  const fields = line.split("\t");
  assert.equal(fields.length, columns.length);
  return Object.fromEntries(columns.map((key, i) => [key, fields[i]]));
});
const clean = (value) => value.replace(/ \(.*/, "");
const match = "LCS/2026 Season/Spring Playoffs_Round 1_1";
const byGame = Object.groupBy(players, (row) => row.GameId);
const bySeries = Object.groupBy(games, (row) => row.MatchId);
const sheets = new Map(drafts.map((row) => [row.GameId, row]));
for (const { id } of LEAGUE.champions) assert(existsSync("public/champions/" + id + ".png"), id);
const known = (name) => {
  assert(LEAGUE.byName.has(name), name);
  return name;
};
const records = games
  .map((g) => {
    const d = sheets.get(g.GameId);
    const rows = byGame[g.GameId];
    assert.equal(rows.length, 10);
    const teams = [1, 2].map((n) => {
      const prefix = "Team" + n;
      const name = d[prefix];
      const five = ROLES.map((r) => rows.find((p) => p.Team === name && p.Role === ROLE_LABEL[r]));
      const picks = five.map((p) => known(p.Champion));
      assert.deepEqual(new Set(picks), new Set(five.map((_, i) => d[prefix + "Pick" + (i + 1)])));
      const bans = five
        .map((_, i) => d[prefix + "Ban" + (i + 1)])
        .filter((x) => x !== "None")
        .map(known);
      return { name: clean(name), players: five.map((p) => clean(p.Player)), picks, bans };
    });
    return { date: rows[0].Date.slice(0, 10), number: +g.GameInMatch, teams };
  })
  .sort((a, b) => a.date.localeCompare(b.date) || a.number - b.number);
const featured = bySeries[match].sort((a, b) => a.GameInMatch - b.GameInMatch);
const names = ["Cloud9", "FlyQuest"];
const index = (t) => {
  assert(names.includes(t));
  return names.indexOf(t);
};
const replay = featured.map((g) => {
  const d = sheets.get(g.GameId);
  assert.equal(g.FirstPick, d.Team1);
  const count = {};
  const actions = DRAFT_ORDER.map(({ kind, actor }) => {
    const t = actor === "A" ? 1 : 2;
    const k = "Team" + t + (kind === "ban" ? "Ban" : "Pick");
    count[k] = (count[k] || 0) + 1;
    const champion = known(d[k + count[k]]);
    const side = d["Team" + t] === g.Blue ? "blue" : "red";
    if (kind === "ban") return { side, kind, champion };
    const p = byGame[g.GameId].find((p) => p.Champion === champion);
    return { side, kind, champion, role: ROLES.find((r) => ROLE_LABEL[r] === p.Role) };
  });
  return {
    actions,
    blueTeam: String(index(g.Blue)),
    redTeam: String(index(g.Red)),
    firstPick: g.FirstPick === g.Blue ? "blue" : "red",
    selection: index(g.FirstSelection),
    choice: g.SideSelection === g.FirstSelection ? "side" : "order",
    winner: g.Winner === "1" ? "blue" : "red",
    number: +g.GameInMatch,
    drafts: [],
  };
});
const date = featured[0].DateTime.slice(0, 10);
const starters = names.map((t) =>
  ROLES.map((r) => clean(byGame[featured[0].GameId].find((p) => p.Team === t && p.Role === ROLE_LABEL[r]).Player)),
);
const tags = {
  Cloud9: "C9",
  "Team Liquid": "TL",
  Sentinels: "SEN",
  Disguised: "DSG",
  "Shopify Rebellion": "SR",
  FlyQuest: "FLY",
  Dignitas: "DIG",
  LYON: "LYON",
  "Zeu5 Esports": "Z5",
  "Maryville University": "MU",
  Fuego: "FUE",
  "Cupid Esports": "CPD",
};
const library = { records, tags, featured: { replay, date, names, starters } };
writeFileSync(new URL("../public/library.json", import.meta.url), JSON.stringify(library));
console.log(
  records.length + " games,",
  new Set(players.map((p) => clean(p.Team))).size + " teams,",
  new Set(players.map((p) => clean(p.Player))).size + " players",
);
for (const n of [3, 5]) {
  const series = Object.values(bySeries).filter((a) => +a[0].BestOf === n);
  console.log(
    "Best of",
    n,
    series.filter((g) => g.length >= Math.ceil(n / 2) + 1).length,
    "of",
    series.length,
    "went beyond a sweep",
  );
}
