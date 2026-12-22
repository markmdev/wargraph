import { EXAMPLE } from "./champions.ts";
import { esc } from "./dom.ts";
import { LEAGUE, portraitUrl } from "./league.ts";
import { sigil } from "./sigils.ts";

const missing = new Set<string>();

function portrait(name: string, size: number): string {
  const champion = LEAGUE.byName.get(name);
  if (!champion) throw new Error(`Unknown champion ${name}`);
  const letters = Array.from(name.replace(/[^\p{L}]/gu, "")).slice(0, 2).join("");
  const image = missing.has(champion.id) ? "" : `<img src="${portraitUrl(champion.id)}" data-portrait="${champion.id}" width="${size}" height="${size}" alt="" loading="lazy" decoding="async">`;
  return `<span class="sigil portrait" style="--face:${size}px"><svg viewBox="0 0 48 48" aria-hidden="true"><text class="sg-mono" x="24" y="24" dy=".36em" text-anchor="middle">${esc(letters)}</text></svg>${image}</span>`;
}

export const face = (name: string, size: number) => (EXAMPLE.byName.has(name) ? sigil(name, size) : portrait(name, size));

export function watchPortraits(root: HTMLElement) {
  root.addEventListener("error", (ev) => {
    const image = ev.target;
    if (!(image instanceof HTMLImageElement) || !image.dataset.portrait) return;
    missing.add(image.dataset.portrait);
    image.remove();
  }, { capture: true });
}
