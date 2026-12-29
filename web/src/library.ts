import { ROLES } from "./champions.ts";
import { blankPlayer, newSeries, parseSeries, type Game, type Player, type Team } from "./series.ts";

type Lineup = { name: string; players: string[]; picks: string[]; bans: string[] };
type RecordRow = { date: string; number: number; teams: Lineup[] };
export type Library = {
  records: RecordRow[];
  tags?: Record<string, string>;
  featured: { names: string[]; starters: string[][]; date: string; replay: Game[] };
};

export function scout(lib: Library, before?: string) {
  const records = lib.records.filter((g) => !before || g.date < before);
  const latest = new Map<string, string[]>();
  const stats = new Map<string, Map<string, { games: number; last: string }>>();
  for (const g of records)
    for (const t of g.teams) {
      latest.set(t.name, t.players);
      t.players.forEach((name, i) => {
        const pool = stats.get(name) ?? new Map();
        const c = t.picks[i];
        pool.set(c, { games: (pool.get(c)?.games ?? 0) + 1, last: g.date });
        stats.set(name, pool);
      });
    }
  const history = (name: string) =>
    Array.from(stats.get(name) ?? [], ([champion, stat]) => ({ champion, ...stat })).sort(
      (a, b) => b.games - a.games || b.last.localeCompare(a.last),
    );
  const player = (name: string): Player => ({
    ...blankPlayer(name),
    regulars: history(name)
      .filter((c) => c.games >= 2)
      .map((c) => c.champion),
  });
  const team = (name: string, players = latest.get(name)): Team => ({
    name,
    players: ROLES.map((_, i) => player(players?.[i] ?? "")),
  });
  const tendencies = (name: string, n = 0) => {
    const rows = records.flatMap((g) => (!n || g.number === n ? g.teams.filter((t) => t.name === name) : []));
    const tally = (key: "picks" | "bans") => {
      const total = new Map<string, number>();
      for (const t of rows) for (const c of new Set(t[key])) total.set(c, (total.get(c) ?? 0) + 1);
      return Array.from(total, ([name, count]) => ({ name, count })).sort(
        (a, b) => b.count - a.count || a.name.localeCompare(b.name),
      );
    };
    return { games: rows.length, picks: tally("picks"), bans: tally("bans") };
  };
  return {
    team,
    player,
    history,
    tendencies,
    teams: [...latest.keys()].sort(),
    tag: (name: string) => lib.tags?.[name] ?? "",
    players: [...stats.keys()].sort(),
  };
}
export type Scout = ReturnType<typeof scout>;
export function replay(lib: Library, n = 5, step = 0) {
  const { names, date, starters, replay } = lib.featured;
  const data = scout(lib, date);
  const [a, b] = names.map((name, i) => data.team(name, starters[i]));
  const s = newSeries(a, b, 5);
  s.before = date;
  s.games = structuredClone(replay.slice(0, n));
  const game = s.games[n - 1];
  game.winner = null;
  game.actions.length = step;
  return parseSeries(s);
}
export async function library(): Promise<Library> {
  const res = await fetch("/library.json");
  if (!res.ok) throw Error("Library unavailable");
  return res.json();
}
