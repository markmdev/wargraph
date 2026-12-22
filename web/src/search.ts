import type { Catalog, Champion } from "./champions.ts";

const plain = (text: string) => text.normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");

function rank({ id, name }: Champion, q: string): number | null {
  const whole = plain(name);
  const words = name.split(/[^\p{L}\p{N}']+/u).map(plain).filter(Boolean);
  if (whole === q || plain(id) === q) return 0;
  if (whole.startsWith(q) || (words.length > 1 && words.map((w) => w[0]).join("") === q)) return 1;
  if (words.some((w) => w.startsWith(q))) return 2;
  return whole.includes(q) ? 3 : null;
}

export interface Match {
  champion: Champion;
  rank: number;
}

export function matches(catalog: Catalog, query: string): Match[] {
  const q = plain(query);
  if (!q) return [];
  return catalog.champions
    .flatMap((champion) => {
      const r = rank(champion, q);
      return r === null ? [] : [{ champion, rank: r }];
    })
    .sort((a, b) => a.rank - b.rank);
}

export const narrow = (found: readonly Match[], fits: (champion: Champion) => boolean) => found.filter((m) => m.rank === 0 || fits(m.champion));

export function bestOpen(found: readonly Match[], open: (name: string) => boolean): string | null {
  const closest = found.filter((m) => m.rank === found[0].rank);
  return closest.find((m) => open(m.champion.name))?.champion.name ?? null;
}

export function readNames(catalog: Catalog, text: string): { names: string[]; unknown: string[] } {
  const names = new Set<string>();
  const unknown: string[] = [];
  for (const entry of text.split(/[,;\n\t]+/).map((part) => part.trim()).filter(Boolean)) {
    const [first] = matches(catalog, entry);
    if (first && first.rank <= 1) names.add(first.champion.name);
    else unknown.push(entry);
  }
  return { names: [...names], unknown };
}
