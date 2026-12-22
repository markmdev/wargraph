import { ROLES, ROLE_LABEL } from "./champions.ts";
import { esc } from "./dom.ts";
import { face } from "./faces.ts";
import { teamLabel } from "./names.ts";
import { glyph } from "./svg.ts";
import type { DeskView } from "./view.ts";
import { isShowcase } from "./showcase.ts";
import { COMFORT_GAMES, hasPool, isEntered } from "./warroom.ts";

const FACES = 9;

export const comfortMeaning = (view: DeskView) => view.room.record ? `${COMFORT_GAMES}+ games in the role` : isShowcase(view.series) ? "in the role’s example pool" : "in the pool you entered";

export function comfortTable(view: DeskView): string {
  const { room, series, current } = view;
  if (!hasPool(room, "us") && !hasPool(room, "them")) {
    const add = view.editable ? `<button type="button" class="btn small" data-action="edit-teams">Add comfort pools</button>` : "";
    return `<div class="no-pools"><p>Enter the champions each player is comfortable on to see what every pick costs the next game.</p>${add}</div>`;
  }
  const column = current.pools.next ?? current.pools.now;
  const cell = (seat: "us" | "them", role: (typeof ROLES)[number]) => {
    const entered = room.pools[seat][role];
    const left = column.cells[role][seat];
    if (!isEntered(room, seat, role)) return `<td class="unknown">Not entered</td>`;
    if (!left.length) return `<td class="gone"><b class="num">0</b><span>None left</span></td>`;
    const spent = entered.filter((name) => !left.includes(name));
    const names = left.map(esc).join(", ");
    if (room.record) return `<td><b class="num">${left.length}</b><span class="names">${names}</span></td>`;
    const row = [...left.map((name) => ({ name, cls: "" })), ...spent.map((name) => ({ name, cls: " spent" }))];
    const faces = row.slice(0, FACES).map(({ name, cls }) => `<i class="mini${cls}" title="${esc(name)}${cls ? ", gone" : ""}">${face(name, 22)}</i>`).join("");
    const more = row.length > FACES ? `<small>+${row.length - FACES}</small>` : "";
    return `<td><b class="num">${left.length}</b><span class="sr">${names}</span><span class="minis" aria-hidden="true">${faces}${more}</span></td>`;
  };
  const rows = ROLES.map((role) => `<tr data-role="${role}"><th scope="row">${glyph(role, 12)}<span>${ROLE_LABEL[role]}</span></th>${cell("us", role)}${cell("them", role)}</tr>`).join("");
  const title = room.record ? `Comfort = ${COMFORT_GAMES}+ games` : "Comfort = in the pool";
  const head = (id: string) => `<th scope="col">${esc(teamLabel(series, id).name)}</th>`;
  return `<table class="comfort-table" data-testid="comfort-table" aria-label="Comfort picks left ${current.pools.next ? "next game" : "in this game"}, by role"><thead><tr><th scope="col">${title}</th>${head(series.teamA)}${head(series.teamB)}</tr></thead><tbody>${rows}</tbody></table>`;
}
