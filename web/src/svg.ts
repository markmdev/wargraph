import { type Role } from "./champions.ts";

const LANES: Record<Role, string> = {
  TOP: '<path d="M2 2h20l-5 5H7v10l-5 5Z"/><path opacity=".4" d="M10 10h4v4h-4zm-2 12 3-3h8v-8l3-3v14Z"/>',
  JNG: '<path d="M11 22C10 14 5 12 2 8c1 7 4 10 9 14Zm2 0C14 14 19 12 22 8c-1 7-4 10-9 14ZM12 16C9 10 6 8 6 1l6 8 6-8c0 7-3 9-6 15Z"/>',
  MID: '<path d="M2 18 18 2h4v4L6 22H2Z"/><path opacity=".5" d="M2 2h11l-4 4H6v3l-4 4zm20 20H11l4-4h3v-3l4-4Z"/>',
  BOT: '<path d="M22 22H2l5-5h10V7l5-5Z"/><path opacity=".4" d="M10 10h4v4h-4zM16 2l-3 3H5v8l-3 3V2Z"/>',
  SUP: '<path d="m12 1 4 4-4 4-4-4ZM0 6l9 3 1 4-5-1zm24 0-9 3-1 4 5-1ZM12 10l3 7-3 6-3-6Z"/>',
};

export function glyph(role: Role, size = 15): string {
  return `<svg class="glyph" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${LANES[role]}</svg>`;
}
