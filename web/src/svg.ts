import type { Role } from "./champions.ts";

export function roleGlyphPath(role: Role, s = 6): string {
  switch (role) {
    case "TOP":
      return `M0,${-s} L${s},${s * 0.8} L${-s},${s * 0.8} Z`;
    case "JNG":
      return `M0,${-s} L${s},0 L0,${s} L${-s},0 Z`;
    case "MID":
      return `M${s},0 A${s},${s} 0 1 0 ${-s},0 A${s},${s} 0 1 0 ${s},0 Z`;
    case "BOT":
      return `M${-s * 0.82},${-s * 0.82} H${s * 0.82} V${s * 0.82} H${-s * 0.82} Z`;
    case "SUP": {
      const a = s * 0.34;
      return `M${-a},${-s} H${a} V${-a} H${s} V${a} H${a} V${s} H${-a} V${a} H${-s} V${-a} H${-a} Z`;
    }
  }
}

export function glyph(role: Role, size = 12, cls = ""): string {
  const r = size / 2;
  return `<svg class="glyph ${cls}" width="${size}" height="${size}" viewBox="${-r - 1} ${-r - 1} ${size + 2} ${size + 2}" aria-hidden="true"><path d="${roleGlyphPath(role, r)}"/></svg>`;
}

export const MARK = `<svg class="mark" viewBox="0 0 32 32" aria-hidden="true"><path class="mark-blue" d="M6.5 6.5v19"/><path class="mark-red" d="M25.5 6.5v19"/><path class="mark-snake" d="M11.6 8.6 20.4 13.6 11.6 18.4 20.4 23.4"/></svg>`;

const icon = (d: string) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

export const ICON = {
  chevron: icon("M7 10l5 5 5-5"),
  close: icon("M6 6l12 12M18 6L6 18"),
  search: icon("M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14ZM20 20l-4-4"),
  undo: icon("M9 5L4 10l5 5M4 10h10.5a4.75 4.75 0 0 1 0 9.5H12"),
  check: icon("M5 12.5l4.5 4.5L19 7.5"),
};
