import { CHAMPIONS, champ, type Role, type Tag } from "./champions.ts";

const SHAPE: Record<Role, string> = {
  TOP: "M24 4.5 44.5 41.5H3.5Z",
  JNG: "M24 2.5 45.5 24 24 45.5 2.5 24Z",
  MID: "M3.5 24a20.5 20.5 0 1 0 41 0a20.5 20.5 0 1 0-41 0Z",
  BOT: "M9 5h30a4 4 0 0 1 4 4v30a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4Z",
  SUP: "M14 3.5h20V14h10.5v20H34v10.5H14V34H3.5V14H14Z",
};

const MONOGRAM_Y: Record<Role, number> = { TOP: 31.5, JNG: 24, MID: 24, BOT: 24, SUP: 24 };

export const SIGIL_DEFS = `<svg class="sigil-defs" width="0" height="0" aria-hidden="true"><defs>${Object.entries(SHAPE)
  .map(([role, d]) => `<clipPath id="sigil-clip-${role}"><path d="${d}"/></clipPath>`)
  .join("")}</defs></svg>`;

function monograms(): ReadonlyMap<string, string> {
  const taken = new Set<string>();
  const out = new Map<string, string>();
  for (const { name } of CHAMPIONS) {
    const rest = [...name.slice(1).toLowerCase()];
    const letter = rest.find((c) => !taken.has(name[0] + c));
    if (!letter) throw new Error(`No free monogram for ${name}`);
    taken.add(name[0] + letter);
    out.set(name, name[0] + letter);
  }
  return out;
}

const MONOGRAMS = monograms();

export function monogram(name: string): string {
  const m = MONOGRAMS.get(name);
  if (!m) throw new Error(`Unknown champion ${name}`);
  return m;
}

function seedOf(name: string): number {
  let hash = 2166136261;
  for (let i = 0; i < name.length; i++) hash = Math.imul(hash ^ name.charCodeAt(i), 16777619);
  return hash >>> 0;
}

const n = (x: number) => Number(x.toFixed(1));

function pattern(tag: Tag, seed: number): string {
  const pitch = 6 + (seed % 3);
  const phase = (seed >>> 3) % pitch;
  const parts: string[] = [];
  switch (tag) {
    case "early":
      for (let x = -14 + phase; x < 56; x += pitch + 3) parts.push(`M${x} 6 ${x + 11} 24 ${x} 42`);
      break;
    case "scaling":
      for (let i = 0, x = 4 + phase; x < 46; x += pitch, i++) parts.push(`M${x} 46V${n(40 - i * (34 / (40 / pitch)))}`);
      break;
    case "engage":
      for (let i = 0; i < 10; i++) {
        const a = ((i * 36 + (seed % 36)) * Math.PI) / 180;
        parts.push(`M${n(24 + 7 * Math.cos(a))} ${n(24 + 7 * Math.sin(a))} ${n(24 + 34 * Math.cos(a))} ${n(24 + 34 * Math.sin(a))}`);
      }
      break;
    case "poke":
      for (let y = 4 + phase, row = 0; y < 46; y += pitch, row++) for (let x = 4 + (row % 2 ? pitch / 2 : 0); x < 46; x += pitch) parts.push(`M${n(x)} ${y}h.01`);
      break;
    case "peel":
      for (let r = 5 + phase; r < 34; r += pitch) parts.push(`M${24 - r} ${n(30)}a${r} ${r} 0 1 0 ${2 * r} 0`);
      break;
    case "pick":
      for (let o = -36 + phase; o <= 36; o += pitch + 4) parts.push(`M${o} 0 ${o + 48} 48M${48 - o} 0 ${-o} 48`);
      break;
  }
  return parts.join("");
}

export function sigil(name: string, size = 40): string {
  const c = champ(name);
  const seed = seedOf(name);
  const lean = n(c.tempo * 28);
  const [first, second] = c.tags;
  const under = second ? `<path class="sg-b sg-${second}" d="${pattern(second, seed >>> 5)}"/>` : "";
  return `<svg class="sigil" width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true"><path class="sg-plate" d="${SHAPE[c.role]}"/><g clip-path="url(#sigil-clip-${c.role})"><g transform="rotate(${lean} 24 24)">${under}<path class="sg-a sg-${first}" d="${pattern(first, seed)}"/></g></g><path class="sg-edge" d="${SHAPE[c.role]}"/><text class="sg-mono" x="24" y="${MONOGRAM_Y[c.role]}" dy=".36em" text-anchor="middle">${monogram(name)}</text></svg>`;
}
