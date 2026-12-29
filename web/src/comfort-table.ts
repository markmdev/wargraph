import { ROLES } from "./champions.ts";
import { esc } from "./dom.ts";
import { face } from "./faces.ts";
import { teamLabel } from "./names.ts";
import { lane } from "./svg.ts";
import type { DeskView } from "./view.ts";
import { comfortMeaning, hasPool, isEntered, leftLabel } from "./warroom.ts";

const FACES = 9;

export function comfortTable(view: DeskView): string {
  const { room, series, current } = view;
  if (!hasPool(room, "us") && !hasPool(room, "them")) {
    const add = view.editable ? `<button type="button" class="btn small" data-action="edit-teams">Add comfort pools</button>` : "";
    return `<div class="no-pools"><p>Enter the champions each player is comfortable on to see what every pick costs the next game.</p>${add}</div>`;
  }
  const column = current.pools.next ?? current.pools.now;
  const peers = view.lines.filter((line) => line !== current && line.actions.length === current.actions.length);
  let hasDifference = false;
  const cell = (seat: "us" | "them", role: (typeof ROLES)[number]) => {
    const entered = room.pools[seat][role];
    const left = column.cells[role][seat];
    if (!isEntered(room, seat, role)) return `<td class="unknown">Not entered</td>`;
    const different = peers.filter((line) => {
      const names = (line.pools.next ?? line.pools.now).cells[role][seat];
      return names.length !== left.length || names.some((n) => !left.includes(n));
    });
    if (different.length) hasDifference = true;
    const hint = different.length ? `Differs from ${different.map((line) => line.letter ? "line " + line.letter : "current draft").join(", ")}` : "";
    const open = `<td data-seat="${seat}" class="${left.length ? "" : "gone"}${hint ? " different" : ""}" title="${hint}"><b class="num">${left.length}</b>${hint ? `<span class="sr">${hint}</span>` : ""}`;
    const spent = entered.filter((name) => !left.includes(name));
    const names = left.map(esc).join(", ");
    if (room.record) return `${open}<span class="names">${names || "None left"}</span></td>`;
    const row = [...left.map((name) => ({ name, cls: "" })), ...spent.map((name) => ({ name, cls: " spent" }))];
    const faces = row.slice(0, FACES).map(({ name, cls }) => `<i class="mini${cls}" title="${esc(name)}${cls ? ", gone" : ""}">${face(name, 28)}</i>`).join("");
    const more = row.length > FACES ? `<small>+${row.length - FACES}</small>` : "";
    return `${open}<span class="sr">${names || "None left"}</span><span class="minis" aria-hidden="true">${faces}${more}</span></td>`;
  };
  const rows = ROLES.map((role) => `<tr data-role="${role}"><th scope="row">${lane(role)}</th>${cell("us", role)}${cell("them", role)}</tr>`).join("");
  const title = current.pools.next ? `G${column.game} · ${leftLabel(column)}` : "This game";
  const difference = hasDifference ? '<span class="diff-key">Differs between lines</span>' : "";
  const head = (id: string) => `<th scope="col">${esc(teamLabel(series, id).name)}</th>`;
  return `<table class="comfort-table" data-testid="comfort-table" aria-label="Comfort picks left ${current.pools.next ? "next game" : "in this game"}, by role"><thead><tr><th scope="col">${title}</th>${head(series.teamA)}${head(series.teamB)}</tr></thead><tbody>${rows}</tbody></table><p class="cost-sub">${comfortMeaning(room)}${difference}</p>`;
}
