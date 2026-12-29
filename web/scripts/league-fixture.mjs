import { LEAGUE } from "../src/league.ts";

const names = ["North", "South", "East"];
const roster = (name) => ["Top", "Jungle", "Mid", "Bot", "Support"].map((r) => name + r);
const records = Array.from({ length: 6 }, (_, i) => ({
  date: "2026-03-0" + (i + 1),
  number: (i % 3) + 1,
  teams: [
    {
      name: i >= 4 ? "East" : "North",
      players: roster(i >= 4 ? "East" : "North"),
      bans: ["Bard"],
      picks: ["Gnar", "Vi", "Zoe", "Jhin", "Thresh"],
    },
    {
      name: "South",
      players: roster("South"),
      bans: i % 3 === 2 ? ["Gragas"] : ["Karma"],
      picks:
        i < 2 ? ["Graves", "Elise", "Ahri", "Varus", "Leona"] : ["Jax", "Graves", "Ahri", "Varus", "Leona"],
    },
  ],
}));
export const catalog = LEAGUE.champions.map((c) => c.name);
export const replay = Array.from({ length: 5 }, (_, i) => {
  const steps = "bb rb bb rb bb rb bp rp rp bp bp rp rb bb rb bb rp bp bp rp".split(" ");
  const roles = { b: 0, r: 0 };
  const actions = steps.map(([seat, k], j) => ({
    side: seat === "b" ? "blue" : "red",
    kind: k === "p" ? "pick" : "ban",
    champion: catalog[i * 20 + j],
    ...(k === "p" ? { role: ["TOP", "JNG", "MID", "BOT", "SUP"][roles[seat]++] } : {}),
  }));
  return {
    number: i + 1,
    blueTeam: "0",
    redTeam: "1",
    firstPick: "blue",
    selection: null,
    choice: "side",
    winner: i % 2 ? "red" : "blue",
    drafts: [],
    actions,
  };
});
export const fixture = {
  tags: { North: "NTH", South: "STH", East: "EST" },
  records,
  featured: { replay, names: names.slice(0, 2), date: "2026-04-04", starters: names.slice(0, 2).map(roster) },
};
