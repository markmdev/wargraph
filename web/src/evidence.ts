import { ROLES, ROLE_LABEL, type Role } from "./champions.ts";
import { FLOOR } from "./cohort.ts";
import { dragonLabels, laterGameNote } from "./dossier.ts";
import { $, $$, esc } from "./dom.ts";
import { other } from "./fearless.ts";
import { teamLabel } from "./names.ts";
import { goldText } from "./macro.ts";
import { BEST_OF } from "./scenario.ts";
import { goldChart, goldSpan, schematic } from "./schematic.ts";
import { comfortMeaning } from "./comfort-table.ts";
import { glyph, ICON } from "./svg.ts";
import { lineKey, type DeskActions, type DeskView } from "./view.ts";
import { gameLabel, isEntered, lineLabel, type LineEval, type PoolColumn } from "./warroom.ts";

export const SECTIONS = ["macro", "pools"] as const;
export type Section = (typeof SECTIONS)[number];

export const isSection = (value: string): value is Section => (SECTIONS as readonly string[]).includes(value);

const AND = new Intl.ListFormat("en", { type: "conjunction" });
const dialog = () => $<HTMLDialogElement>("dialog.why");
let section: Section = SECTIONS[0];

function macro(view: DeskView, e: LineEval): string {
  const { room } = view;
  const side = room.us;
  const m = e.macro;
  if (!room.record || !m) return "";
  const base = room.record.baseline;
  const head = `<div class="sec-head"><h2>First dragon and gold at 14:00</h2></div>`;
  if (!e.supported || !m.rates || !m.bands || !m.gold) {
    return `${head}<div class="refuse" data-testid="off-support-stamp"><b class="scrim">Not enough games to compare</b><p>First dragon and gold are left out for this draft because:</p><ul>${e.refusals.map((r) => `<li>${esc(r)}.</li>`).join("")}</ul></div>`;
  }
  const labels = dragonLabels(room);
  const bars = `<ul class="dbars" data-testid="macro-band">${([other(side), side, "neither"] as const)
    .map((k) => {
      const [lo, hi] = m.bands![k];
      const [blo] = base.bands![k];
      return `<li class="${k}"><span class="dl">${esc(labels[k].replace(/ \((blue|red)\)$/, ""))}</span><span class="dtrack"><i style="left:${lo}%;width:${hi - lo}%"></i><u style="left:${blo}%"></u></span><b>${lo}–${hi}%</b></li>`;
    })
    .join("")}</ul>
      <p class="cohort">${esc(m.label)} · <b>${m.nBand}</b> similar simulated games across ${FLOOR.series}+ series and ${FLOOR.opponents}+ opponents. The tick and the dashed gold line show all ${side}-side games. Gold scale ±${(goldSpan(m.gold, base.gold!) / 1000).toFixed(1)}k.</p>
      <p class="caveat">Describes similar simulated drafts. It is not a prediction of this game.</p>`;
  return `${head}
    <div class="macro-body">
      <div class="macro-viz"><div class="schem-wrap">${schematic(m, m.rates, room)}</div>
      <div class="gold ${side}" data-testid="gold"><div class="gold-head"><span>Earned gold, ${esc(teamLabel(room.series, room.series.teamA).name)}</span><b class="g14" data-testid="gold-14">${goldText(m.gold.median[14])}</b></div>${goldChart(m.gold, base.gold!)}</div></div>
      <div class="macro-read">${bars}</div>
    </div>`;
}

function poolCell(view: DeskView, column: PoolColumn, role: Role, back: string[]): string {
  const cell = column.cells[role];
  const a = teamLabel(view.series, view.series.teamA);
  const b = teamLabel(view.series, view.series.teamB);
  const team = (tag: string, seat: "us" | "them", names: string[]) => `<span class="pteam"><i>${esc(tag)}</i><b>${isEntered(view.room, seat, role) ? names.length : "–"}</b><span class="pnames">${names.map(esc).join(", ") || (isEntered(view.room, seat, role) ? "none left" : "not entered")}</span></span>`;
  return `<td data-role="${role}" data-game="g${column.game}" data-us="${esc(cell.us.join(","))}" data-them="${esc(cell.them.join(","))}">${team(a.tag, "us", cell.us)}${team(b.tag, "them", cell.them)}${back.length ? `<em class="returns">${esc(AND.format(back))} ${back.length > 1 ? "are" : "is"} legal again</em>` : ""}</td>`;
}

function pools(view: DeskView, e: LineEval): string {
  const { now, next } = e.pools;
  const rows = ROLES.map((r) => {
    const back = next ? e.actions.filter((a) => a.kind === "ban" && next.cells[r].us.includes(a.champion)).map((a) => a.champion) : [];
    return `<tr><th scope="row">${glyph(r, 12)}<span>${ROLE_LABEL[r]}</span></th>${poolCell(view, now, r, [])}${next ? poolCell(view, next, r, back) : ""}</tr>`;
  }).join("");
  const nextHead = !next
    ? ""
    : next.conditional
      ? `<th scope="col" data-conditional="true">${gameLabel(next.game, true)}${next.game === BEST_OF && view.room.record ? ` · ${view.room.record.world.g5.band} of series get there` : ""}</th>`
      : `<th scope="col">Game ${next.game}, after this draft</th>`;
  const later = next && !next.conditional ? `<p class="pools-note" data-testid="later-note" data-conditional="true">${esc(laterGameNote(view.room.game.number))}</p>` : "";
  return `<div class="sec-head"><h2>Comfort picks left by role</h2><span class="sub">Comfort means ${comfortMeaning(view)}</span></div>
    <table aria-label="Comfort picks left by role"><thead><tr><th scope="col"><span class="sr">Role</span></th><th scope="col">Game ${now.game}, now</th>${nextHead}</tr></thead><tbody>${rows}</tbody></table>${later}`;
}

export function renderEvidence(view: DeskView) {
  if (!dialog().open) return;
  const e = view.current;
  $(".why-line").textContent = `Game ${view.room.game.number} · ${view.review ? "Locked draft" : lineLabel(e)}`;
  const picker = $<HTMLElement>(".why-switch");
  picker.hidden = view.lines.length < 2;
  picker.innerHTML = view.lines
    .map((line) => `<button type="button" role="radio" aria-checked="${line === e}" aria-label="Show ${lineLabel(line)}" data-line="${lineKey(line)}">${line.letter ?? "Draft"}</button>`)
    .join("");
  $(`[aria-checked="true"]`, picker)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  $<HTMLElement>(".why .macro").hidden = !view.room.record;
  $(".why-title h2").textContent = view.room.record ? "Evidence" : "Pools by game";
  $(".why .macro").innerHTML = macro(view, e);
  $(".why .pools").innerHTML = pools(view, e);
}

export function openEvidence(view: DeskView, target: Section = SECTIONS[0]) {
  section = view.room.record ? target : "pools";
  if (!dialog().open) dialog().showModal();
  renderEvidence(view);
  const body = $<HTMLElement>(".why-body");
  body.scrollTop = $<HTMLElement>(`.why .${section}`).offsetTop - parseFloat(getComputedStyle(body).paddingTop);
}

export function closeEvidence() {
  if (dialog().open) dialog().close();
}

export const evidenceSection = (): Section | null => (dialog().open ? section : null);

export function mountEvidence(actions: DeskActions, onClose: () => void) {
  $("#app").insertAdjacentHTML(
    "beforeend",
    `<dialog class="why" data-testid="why" aria-label="Evidence">
      <header class="why-bar">
        <div class="why-title"><h2>Evidence</h2><span class="why-line"></span></div>
        <div class="why-switch" role="radiogroup" aria-label="Line shown"></div>
        <button type="button" class="icon-btn" data-action="close-why" aria-label="Close evidence">${ICON.close}</button>
      </header>
      <div class="why-body">
        <section class="macro" data-section="macro" data-testid="macro" aria-label="First dragon and gold"></section>
        <section class="pools" data-section="pools" data-testid="pools" aria-label="Comfort picks left by role"></section>
      </div>
    </dialog>`,
  );
  const sheet = dialog();
  sheet.addEventListener("click", (ev) => {
    const el = ev.target as HTMLElement;
    const line = el.closest<HTMLElement>(".why-switch [data-line]")?.dataset.line;
    if (line) {
      actions.viewLine(line === "draft" ? null : line);
      $<HTMLElement>(`.why-switch [data-line="${line}"]`).focus();
      return;
    }
    if (el === sheet || el.closest("[data-action=close-why]")) sheet.close();
  });
  sheet.addEventListener("keydown", (ev) => {
    const radio = (ev.target as HTMLElement).closest<HTMLElement>(".why-switch [data-line]");
    const step = ev.key === "ArrowRight" || ev.key === "ArrowDown" ? 1 : ev.key === "ArrowLeft" || ev.key === "ArrowUp" ? -1 : 0;
    if (!radio || step === 0) return;
    ev.preventDefault();
    const keys = $$<HTMLElement>(".why-switch [data-line]").map((el) => el.dataset.line!);
    const next = keys[(keys.indexOf(radio.dataset.line!) + step + keys.length) % keys.length];
    actions.viewLine(next === "draft" ? null : next);
    $<HTMLElement>(`.why-switch [data-line="${next}"]`).focus();
  });
  sheet.addEventListener("close", onClose);
}
