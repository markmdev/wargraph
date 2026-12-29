import { ROLES, ROLE_LABEL } from "./champions.ts";
import { comfortTable } from "./comfort-table.ts";
import { $, $$, esc } from "./dom.ts";
import { DRAFT_ORDER } from "./fearless.ts";
import { teamLabel } from "./names.ts";
import { sideTeam } from "./scenario.ts";
import { lineLetter } from "./series.ts";
import { ICON } from "./svg.ts";
import type { Setup } from "./shell.ts";
import { lineKey, resultLine, type DeskActions, type DeskView } from "./view.ts";
import { bandOf, comfortLeft, comfortToday, gameLabel, hasPool, leftLabel, lineCost, lineLabel, stepGap, type LineEval, type PoolColumn } from "./warroom.ts";

let asking = false;
let last: DeskView | null = null;
let counts = new Map<string, string>();

const signed = (n: number) => (n === 0 ? "±0" : n > 0 ? `+${n}` : `−${-n}`);

function todayCell(view: DeskView, line: LineEval): string {
  const { comfort, picks } = comfortToday(view.room, line, "us");
  const value = picks ? `<b class="num${comfort < picks ? " short" : ""}" data-tick="${lineKey(line)}-today">${comfort}/${picks}</b>` : `<span class="raw">No picks yet</span>`;
  return `<td class="num-cell today" data-label="${todayLabel(view)}">${value}</td>`;
}

const todayLabel = (view: DeskView) => `${esc(teamLabel(view.series, view.series.teamA).tag)} comfort ${view.review ? `in Game ${view.room.game.number}` : "today"}`;

function teamCell(view: DeskView, line: LineEval, who: "us" | "them"): string {
  const base = view.current;
  const left = comfortLeft(line.pools.next, who).length;
  const label = nextLabel(view, who, line);
  if (!hasPool(view.room, who)) return `<td class="num-cell" data-label="${label}"><span class="raw">No pool entered</span></td>`;
  const cost = line === base ? null : lineCost(view.room, line, base);
  const delta = cost?.delta[who === "us" ? "usLeft" : "themLeft"];
  if (!cost || delta == null) {
    const suffix = mixedStages(view) ? `<span class="raw">${leftLabel(line.pools.next!)}</span>` : "";
    return `<td class="num-cell" data-seat="${who}" data-label="${label}"><b class="num" data-tick="${lineKey(line)}-${who}">${left}</b>${suffix}<span class="preview"></span></td>`;
  }
  const gone = who === "us" ? cost.selected.usSpent : cost.selected.themLost;
  const kept = who === "us" ? cost.alternative.usSpent : cost.alternative.themLost;
  const names = [gone.length ? `without ${gone.map(esc).join(", ")}` : "", kept.length ? `keeps ${kept.map(esc).join(", ")}` : ""].filter(Boolean).join(" · ");
  return `<td class="num-cell" data-label="${label}"><b class="delta" data-tick="${lineKey(line)}-${who}">${signed(delta)}</b><span class="raw">${left} ${leftLabel(line.pools.next!)}</span>${names ? `<small>${names}</small>` : ""}</td>`;
}

const mixedStages = (view: DeskView) => view.lines.some((line) => line.pools.next?.basis !== view.current.pools.next?.basis);

function nextLabel(view: DeskView, who: "us" | "them", line = view.current): string {
  const tag = teamLabel(view.series, who === "us" ? view.series.teamA : view.series.teamB).tag;
  const next = line.pools.next!;
  return `${esc(tag)} · G${next.game}${mixedStages(view) ? "" : ` ${leftLabel(next)}`}`;
}

const DRAGON_TITLE = "First dragon in similar drafts";

function dragonCell(view: DeskView, line: LineEval): string {
  if (!view.room.record) return "";
  const bands = line.macro?.bands;
  const tag = esc(teamLabel(view.series, sideTeam(view.room.game, view.room.us).id).tag);
  const others = line.refusals.length - 1;
  const cell = bands
    ? `<b>${bandOf(bands[view.room.us])}</b><small>went to ${tag}</small>`
    : `<span class="scrim" title="${esc(line.refusals.join(". "))}">${esc(line.refusals[0])}${others ? ` <small>+${others} more</small>` : ""}</span>`;
  return `<td class="dragon" data-label="${DRAGON_TITLE}">${cell}</td>`;
}

function headline(view: DeskView): string {
  const { room, current, review } = view;
  if (!hasPool(room, "us")) return hasPool(room, "them") ? "Comfort picks left" : "Comfort pools";
  const { comfort, picks } = comfortToday(room, current, "us");
  const next = current.pools.next;
  const now = picks ? `${review ? `Game ${room.game.number}` : "Today"}: ${comfort}/${picks} comfort` : "";
  const ahead = next ? `${gameLabel(next.game, next.conditional)}: ${comfortLeft(next, "us").length} ${leftLabel(next)}` : "Last game of the series";
  return [now, ahead].filter(Boolean).join(" · ");
}

function table(view: DeskView): string {
  const { series, current, lines, review, room } = view;
  const next = current.pools.next;
  const rows = lines
    .map((line) => {
      const on = line === current;
      const label = review ? "Locked draft" : lineLabel(line);
      const gap = stepGap(line, current);
      const cells = todayCell(view, line) + (next ? teamCell(view, line, "us") + teamCell(view, line, "them") : "");
      return `<tr class="${on ? "on" : ""}"><th scope="row"><button type="button" role="radio" aria-checked="${on}" class="line-pick" data-line="${lineKey(line)}" tabindex="${on ? 0 : -1}"><i class="radio"></i><span>${label}</span><small>${room.picksOnly ? "10 picks" : gap || `${line.actions.length} of ${DRAFT_ORDER.length} set`}</small></button></th>${cells}${dragonCell(view, line)}</tr>`;
    })
    .join("");
  const pinned = current.letter !== null;
  const pin = review
    ? ""
    : pinned
      ? `<span class="pin-state">${ICON.check}Pinned as line ${current.letter}</span>`
      : `<button type="button" class="btn small" data-action="pin" data-testid="pin-line"${view.editable && !view.pinBlocked ? "" : " disabled"}>${view.pinBlocked ?? `Pin as line ${lineLetter(series.pinnedLines.length)}`}</button>`;
  const heads = [todayLabel(view), ...(next ? [nextLabel(view, "us"), nextLabel(view, "them")] : []), ...(room.record ? [DRAGON_TITLE] : [])].map((text) => `<th scope="col">${text}</th>`).join("");
  const known = hasPool(room, "us") || hasPool(room, "them");
  const compare = known ? `<table class="lines${room.record ? "" : " own"}" role="radiogroup" aria-label="Draft lines"><thead><tr><th scope="col">Line</th>${heads}</tr></thead><tbody>${rows}</tbody></table>` : "";
  const tools = `<button type="button" class="btn small" data-action="evidence" data-testid="why-open">${room.record ? "Evidence" : "Pools by game"}</button><button type="button" class="btn small" data-action="dossier" data-testid="prep-line">Prep dossier</button>`;
  return `<div class="cost-head"><h2 data-testid="headline">${headline(view)}</h2><div class="cost-tools">${tools}${pin}</div></div>${compare}${comfortTable(view)}`;
}

const lockable = ({ current, editable }: DeskView) => editable && current.actions.length === DRAFT_ORDER.length && (current.letter === null || current.supported);

function actionRow(view: DeskView): string {
  const { room, series, current, editable, review, notice } = view;
  const n = room.game.number;
  const set = current.actions.length;
  const left = DRAFT_ORDER.length - set;
  const lastGame = series.finishedGames.at(-1)?.number;
  const blocked = current.letter !== null && !current.supported;
  const why = blocked
    ? `<p class="notice scrim" id="lock-why" data-testid="lock-why" title="${esc(current.refusals.join(". "))}">${esc(current.refusals[0])}. Draft it on the board to lock it.</p>`
    : editable && left > 0
      ? `<p class="notice lock-why" id="lock-why" data-testid="lock-why">Set the last ${left === 1 ? "step" : `${left} steps`} to lock Game ${n}</p>`
      : "";
  const status = notice ? `<p class="notice ${notice.tone}" data-testid="notice" role="status">${notice.tone === "locked" ? ICON.check : ""}<span>${esc(notice.text)}</span></p>` : why;
  const reopen = `<button type="button" class="btn" data-action="reopen" data-testid="undo" aria-label="Reopen Game ${lastGame}">${ICON.undo}<span>Reopen</span></button>`;
  const result = `<p class="bar-result" data-testid="bar-result">${esc(resultLine(view))}</p>`;
  const restore = `<button type="button" class="btn" data-action="restore-series" data-testid="restore-series" aria-label="Undo, bring back the last series">${ICON.undo}<span>Undo</span></button>`;
  if (review) {
    const onward = series.game
      ? `<button type="button" class="btn primary next-game" data-game="${series.game.number}" data-testid="next-game">Back to Game ${series.game.number}</button>`
      : `<button type="button" class="btn primary" data-action="new-series">New series</button>`;
    return `${result}${notice?.undo ? `<div class="act-edit">${restore}</div>` : view.canReopen && n === lastGame ? `<div class="act-edit">${reopen}</div>` : ""}${status}<div class="act-out">${onward}</div>`;
  }
  if (asking) {
    const teams = (["blue", "red"] as const).map((side) => {
      const t = sideTeam(room.game, side);
      return `<button type="button" class="btn winner ${side}" data-winner="${t.id}"><i class="dot"></i>${esc(teamLabel(series, t.id).name)}</button>`;
    });
    return `<div class="winners" data-testid="winners"><span class="ask">Who takes Game ${n}?</span>${teams.join("")}<button type="button" class="btn quiet" data-action="cancel-lock">Cancel</button></div>`;
  }
  const back = notice?.undo ? restore : set === 0 && view.canReopen ? reopen : `<button type="button" class="btn" data-action="undo" data-testid="undo"${editable && set > 0 ? "" : " disabled"}>${ICON.undo}<span>Undo</span></button>`;
  const auto = room.record ? `<button type="button" class="btn" data-action="auto" data-testid="auto-draft"${editable && left > 0 ? "" : " disabled"}><span>Auto-draft<span class="long"> this game</span></span></button>` : "";
  return `${result}<div class="act-edit">${back}${auto}</div>${status}
    <div class="act-out">
      <button type="button" class="btn primary" data-action="lock" data-testid="lock-game"${lockable(view) ? "" : " disabled"}${why && !notice ? ` aria-describedby="lock-why"` : ""}>Lock Game ${n}</button>
    </div>`;
}

export function previewCost(view: DeskView, after: PoolColumn | null): string {
  const before = view.current.pools.next;
  const detail: string[] = [];
  for (const seat of ["us", "them"] as const) {
    const cell = $(`.lines .on [data-seat="${seat}"] .preview`);
    if (!cell) continue;
    cell.textContent = "";
    if (!before || !after) continue;
    const from = comfortLeft(before, seat).length;
    const to = comfortLeft(after, seat).length;
    const roles = ROLES.filter((r) => before.cells[r][seat].length !== after.cells[r][seat].length);
    const unchanged = from === to && !roles.length;
    cell.classList.toggle("same", unchanged);
    if (unchanged) {
      cell.textContent = ` → ${to}`;
      continue;
    }
    const role = roles.length === 1 ? roles[0] : null;
    const change = role ? `${ROLE_LABEL[role]} ${before.cells[role][seat].length} → ${after.cells[role][seat].length}` : "";
    const tag = teamLabel(view.series, seat === "us" ? view.series.teamA : view.series.teamB).tag;
    cell.textContent = ` → ${to}${change ? " · " + change : ""}`;
    detail.push(`${tag} ${change || `${from} → ${to}`}`);
  }
  if (!after) return "";
  return `G${after.game}${after.basis === "projected" ? " projected" : ""} · ${detail.join(" · ") || "No change in pool size"}`;
}

function tick() {
  const seen = new Map<string, string>();
  for (const el of $$<HTMLElement>(".cost [data-tick]")) {
    const key = el.dataset.tick!;
    seen.set(key, el.textContent ?? "");
    if (counts.has(key) && counts.get(key) !== el.textContent) el.classList.add("tick");
  }
  counts = seen;
}

function paint(view: DeskView) {
  $(".cost").innerHTML = table(view);
  $(".actions").innerHTML = actionRow(view);
  $<HTMLElement>(".actions").classList.toggle("asking", asking);
}

export function renderCost(view: DeskView) {
  if (last && (last.room.game.number !== view.room.game.number || last.series !== view.series || last.current.letter !== view.current.letter)) asking = false;
  if (!lockable(view)) asking = false;
  if (last?.room.game.number !== view.room.game.number) counts = new Map();
  last = view;
  paint(view);
  tick();
}

export function mountCost(actions: DeskActions, setup: Setup) {
  const pickLine = (key: string) => actions.viewLine(key === "draft" ? null : key);
  $(".cost").addEventListener("click", (ev) => {
    const el = ev.target as HTMLElement;
    const line = el.closest<HTMLElement>(".line-pick")?.dataset.line;
    if (line) {
      pickLine(line);
      $<HTMLElement>(`.cost [data-line="${line}"]`).focus();
      return;
    }
    const action = el.closest<HTMLButtonElement>("[data-action]");
    if (!action || action.disabled) return;
    if (action.dataset.action === "pin") actions.pin();
    if (action.dataset.action === "evidence") actions.openEvidence();
    if (action.dataset.action === "dossier") actions.openDossier();
    if (action.dataset.action === "edit-teams") setup.edit();
  });
  $<HTMLElement>(".cost").addEventListener("keydown", (ev) => {
    const radio = (ev.target as HTMLElement).closest<HTMLElement>(".line-pick");
    const step = ev.key === "ArrowDown" || ev.key === "ArrowRight" ? 1 : ev.key === "ArrowUp" || ev.key === "ArrowLeft" ? -1 : 0;
    if (!radio || step === 0) return;
    ev.preventDefault();
    const keys = $$<HTMLElement>(".cost [data-line]").map((el) => el.dataset.line!);
    const next = keys[(keys.indexOf(radio.dataset.line!) + step + keys.length) % keys.length];
    pickLine(next);
    $<HTMLElement>(`.cost [data-line="${next}"]`).focus();
  });
  $(".actions").addEventListener("click", (ev) => {
    const el = ev.target as HTMLElement;
    const winner = el.closest<HTMLElement>("[data-winner]")?.dataset.winner;
    if (winner) {
      asking = false;
      actions.lock(winner);
      return;
    }
    const game = el.closest<HTMLElement>("[data-game]")?.dataset.game;
    if (game) return actions.openGame(Number(game));
    const action = el.closest<HTMLButtonElement>("[data-action]");
    if (!action || action.disabled || !last) return;
    const kind = action.dataset.action;
    if (!kind) return;
    switch (kind) {
      case "undo":
        return actions.undo();
      case "reopen":
        return actions.reopen();
      case "restore-series":
        return actions.restoreSeries();
      case "auto":
        return actions.autoDraft();
      case "new-series":
        return setup.start();
      case "lock":
      case "cancel-lock":
        asking = kind === "lock";
        paint(last);
        $<HTMLElement>(asking ? ".winners [data-winner]" : "[data-action=lock]").focus();
        return;
      default:
        return;
    }
  });
}
