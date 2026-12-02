export const FLOOR = { games: 50, series: 12, opponents: 4, maxShare: 0.1, minEach: 5 } as const;

export interface Unit {
  key: string;
  series: string;
  opponent: string;
  outcome: string;
}

export interface FloorCheck {
  games: boolean;
  series: boolean;
  opponents: boolean;
  dominance: boolean;
  outcomes: boolean;
  unique: boolean;
  pass: boolean;
  reasons: string[];
}

export function floorCheck(units: readonly Unit[], classes: readonly string[]): FloorCheck {
  const n = units.length;
  const perSeries = new Map<string, number>();
  for (const u of units) perSeries.set(u.series, (perSeries.get(u.series) ?? 0) + 1);
  const opponents = new Set(units.map((u) => u.opponent)).size;
  const share = n ? Math.max(...perSeries.values()) / n : 1;
  const counts = classes.map((c) => units.filter((u) => u.outcome === c).length);
  const outcomes = counts.every((k) => k === 0 || (k >= FLOOR.minEach && n - k >= FLOOR.minEach)) && counts.some((k) => k > 0);
  const check = {
    games: n >= FLOOR.games,
    series: perSeries.size >= FLOOR.series,
    opponents: opponents >= FLOOR.opponents,
    dominance: share <= FLOOR.maxShare + 1e-12,
    outcomes,
    unique: new Set(units.map((u) => u.key)).size === n,
  };
  const reasons: string[] = [];
  if (!check.games) reasons.push(`${bucketCount(n)} games, below the 50-game floor`);
  if (!check.series) reasons.push(`${perSeries.size < 12 ? "fewer than 12" : perSeries.size} series, below the 12-series floor`);
  if (!check.opponents) reasons.push(`fewer than 4 opponents`);
  if (!check.dominance) reasons.push(`one series carries more than 10% of the cohort`);
  if (!check.outcomes) reasons.push(`an outcome has fewer than 5 games on one side`);
  if (!check.unique) reasons.push(`duplicate games in the cohort`);
  return { ...check, pass: Object.values(check).every(Boolean), reasons };
}

export function bucketCount(n: number): string {
  const lo = Math.floor(n / 25) * 25;
  return `${lo}–${lo + 24}`;
}

export function band(rate: number): [number, number] {
  const lo = Math.min(Math.floor(rate * 20 + 1e-9) * 5, 95);
  return [lo, lo + 5];
}

export function bandText(rate: number): string {
  const [lo, hi] = band(rate);
  return `${lo}–${hi}%`;
}
