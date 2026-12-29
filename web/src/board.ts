import { ROLES, ROLE_LABEL, type Role } from "./champions.ts";
import { $, esc } from "./dom.ts";
import { DRAFT_ORDER, stepSide, type Side } from "./fearless.ts";
import { face } from "./faces.ts";
import { teamLabel } from "./names.ts";
import { openPool, renderPool } from "./pool.ts";
import { sideTeam } from "./scenario.ts";
import { ICON, lane } from "./svg.ts";
import { seriesStatus, sideLabel, stepLabel, type DeskActions, type DeskView } from "./view.ts";
import { offComfort } from "./warroom.ts";

const PHASE_STARTS = [6, 12, 16];
const PITCH = 14;
const PHASE_GAP = 8;
const EDGE = 12;
const RAIL: Record<Side, number> = { blue: 32, red: 56 };
let shown: { game: number; line: string | null; set: number } | null = null;

function stepHead(view: DeskView): string {
  const { room, step, current, series, review } = view;
  const n = room.game.number;
  const head = (cls: string, title: string, sub: string, meta: string, extra = "") =>
    `<div class="step-now ${cls}"><i class="step-dot"></i><h1 data-testid="hero-title">${esc(title)}<span>${esc(sub)}</span></h1></div><p class="step-meta">${esc(meta)}</p>${extra}`;
  if (review) {
    const played = series.finishedGames[n - 1];
    const winner = teamLabel(series, sideTeam(played, played.winner).id);
    const back = series.game ? `<button type="button" class="btn small next-game" data-game="${series.game.number}">Back to Game ${series.game.number}</button>` : "";
    return head(played.winner, `Game ${n}`, `${winner.name} won`, series.game ? "Locked" : seriesStatus(series), back);
  }
  const line = current.letter ? ` · Line ${current.letter}` : "";
  if (!step) return head("ready", "Draft complete", `Game ${n}`, `20 of 20 set${line}`);
  const choose = view.editable ? `<button type="button" class="btn small choose" data-action="open-pool">Choose champion</button>` : "";
  return head(step.side, stepLabel(step), teamLabel(series, step.team.id).name, `Game ${n} · Step ${step.index + 1} of 20${line}`, choose);
}

function ticks(view: DeskView): string {
  const { room, current, step } = view;
  const items = DRAFT_ORDER.map((order, i) => {
    const state = step?.index === i ? "lit" : i < current.actions.length ? "done" : "todo";
    return `<li class="${stepSide(i, room.game.firstPick)} t-${order.kind} ${state}"></li>`;
  });
  if (view.room.picksOnly) return "";
  return `<ol class="ticks" aria-hidden="true">${items.join("")}</ol>`;
}

function scorebug(view: DeskView): string {
  const { room } = view;
  const [a, b] = room.tally;
  const team = (side: Side) => {
    const id = sideTeam(room.game, side).id;
    const label = teamLabel(room.series, id);
    const yours = id === room.series.teamA ? `<span class="you">Your team</span>` : "";
    const notes = [label.roster ? `${label.roster} roster` : "", room.game.firstPick === side && !room.picksOnly ? "First pick" : ""].filter(Boolean).map((note) => `<span>${esc(note)}</span>`).join("");
    return `<div class="team ${side}"><span class="side-tag">${sideLabel(side)}</span><b class="team-name">${esc(label.name)}</b><span class="team-notes">${yours}${notes}</span></div>`;
  };
  const wins = (side: Side) => (sideTeam(room.game, side).id === room.series.teamA ? a : b);
  return `<div class="scorebug">${team("blue")}<div class="score" aria-label="Series score, blue ${wins("blue")}, red ${wins("red")}"><b>${wins("blue")}</b><span>G${room.game.number}</span><b>${wins("red")}</b></div>${team("red")}</div>`;
}

const NO_FACE = `<span class="sigil no-face"></span>`;

function bans(view: DeskView, side: Side): string {
  const { room, current, step } = view;
  if (view.room.picksOnly) return `<p class="bans-none">Bans weren’t entered for this game</p>`;
  const cells = DRAFT_ORDER.flatMap((order, i) => {
    if (order.kind !== "ban" || stepSide(i, room.game.firstPick) !== side) return [];
    const ban = current.projection.actions[i];
    const lit = step?.index === i ? " lit" : "";
    if (!ban) return `<li class="ban ghost empty${lit}" data-step="${i}">${NO_FACE}<span class="nm">Ban</span></li>`;
    const set = i < current.actions.length;
    return `<li class="ban ${set ? "set" : "ghost"}${lit}" data-step="${i}" title="${esc(ban.champion)} · ${set ? "banned" : "projected ban"}">${face(ban.champion, 30)}<span class="nm">${esc(ban.champion)}</span></li>`;
  });
  return `<ol class="bans" aria-label="${sideLabel(side)} bans">${cells.join("")}</ol>`;
}

function sideColumn(view: DeskView, side: Side): string {
  const { room, current, step, editable } = view;
  const set = current.actions.length;
  const picking = editable && step?.kind === "pick" && step.side === side;
  const picks = current.projection.actions.map((a, i) => ({ a, i })).filter(({ a }) => a.side === side && a.kind === "pick");
  const slots = ROLES.map((role) => {
    const at = picks.findIndex(({ a }) => a.role === role);
    const lit = step?.kind === "pick" && step.side === side && step.role === role;
    const tag = `<span class="slot-role">${lane(role)}</span>`;
    const pick = picks[at];
    const isSet = pick !== undefined && pick.i < set;
    const thin = isSet ? offComfort(room, pick.a) : null;
    const status = isSet ? (room.picksOnly ? "" : `Pick ${at + 1}${view.canMove ? ICON.swap : ""}`) : lit ? "Picking now" : pick ? "Projected" : "";
    const name = pick ? esc(pick.a.champion) : "Open";
    const body = `${tag}${pick ? face(pick.a.champion, 38) : NO_FACE}<span class="slot-main"><b class="nm">${name}</b><small>${thin ? `<span class="when">${status}</span>` : status}${thin ? `<em class="thin">${esc(thin)}</em>` : ""}</small></span>`;
    const label = pick ? `Pick ${ROLE_LABEL[role]} now, projected ${name}` : `Pick ${ROLE_LABEL[role]} now`;
    const content = isSet && view.canMove
      ? `<button type="button" data-move="${pick.i}" aria-label="Move ${name} from ${ROLE_LABEL[role]}" title="Move or swap ${name}">${body}</button>`
      : picking && !isSet ? `<button type="button" data-target="${role}" aria-label="${label}">${body}</button>` : `<div>${body}</div>`;
    return `<li class="slot ${isSet ? "set" : "ghost"}${pick ? "" : " empty"}${lit ? " lit" : ""}"${pick ? ` data-step="${pick.i}"` : ""}>${content}</li>`;
  }).join("");
  const yours = sideTeam(room.game, side).id === room.series.teamA;
  return `<div class="side ${side}${yours ? " yours" : ""}">${bans(view, side)}<ol class="slots" aria-label="${sideLabel(side)} picks">${slots}</ol></div>`;
}

function order(view: DeskView): string {
  if (view.room.picksOnly) return `<div class="order"></div>`;
  const { room, current, step } = view;
  const set = current.actions.length;
  const y = (i: number) => EDGE + i * PITCH + PHASE_STARTS.filter((start) => i >= start).length * PHASE_GAP;
  const at = (i: number) => `${RAIL[stepSide(i, room.game.firstPick)]} ${y(i)}`;
  const height = y(DRAFT_ORDER.length - 1) + EDGE;
  const path = (to: number) => DRAFT_ORDER.slice(0, to + 1).map((_, i) => `${i ? "L" : "M"}${at(i)}`).join("");
  const nodes = DRAFT_ORDER.map((o, i) => {
    const side = stepSide(i, room.game.firstPick);
    const state = step?.index === i ? "lit" : i < set ? "done" : "todo";
    const x = RAIL[side];
    const shape = o.kind === "ban" ? `<circle cx="${x}" cy="${y(i)}" r="3.4"/>` : `<rect x="${x - 4}" y="${y(i) - 4}" width="8" height="8" rx="1.5"/>`;
    const halo = state === "lit" ? `<circle class="halo" cx="${x}" cy="${y(i)}" r="8"/>` : "";
    const num = `<text x="${side === "blue" ? x - 13 : x + 13}" y="${y(i)}" dy=".35em" text-anchor="${side === "blue" ? "end" : "start"}">${i + 1}</text>`;
    return `<g class="node ${o.kind} ${side} ${state}"><title>Step ${i + 1} · ${sideLabel(side)} ${o.kind}</title>${halo}${shape}${num}</g>`;
  }).join("");
  const progress = step ? step.index : set - 1;
  const label = step ? `Pick and ban order, step ${step.index + 1} of 20: ${stepLabel(step)}` : "Pick and ban order, all 20 steps set";
  return `<div class="order"><svg class="order-svg" viewBox="0 0 88 ${height}" role="img" aria-label="${label}">
    <path class="rail blue" d="M${RAIL.blue} 4V${height - 4}"/><path class="rail red" d="M${RAIL.red} 4V${height - 4}"/>
    <path class="snake todo" d="${path(DRAFT_ORDER.length - 1)}"/>${progress > 0 ? `<path class="snake done" d="${path(progress)}"/>` : ""}
    ${nodes}</svg></div>`;
}

function arrive(view: DeskView) {
  const now = { game: view.room.game.number, line: view.current.letter, set: view.current.actions.length };
  const stepped = shown && shown.game === now.game && shown.set + 1 === now.set;
  shown = now;
  if (stepped) $(`.board [data-step="${now.set - 1}"]`)?.classList.add("arrive");
}

export function renderBoard(view: DeskView) {
  $(".stephead").innerHTML = stepHead(view) + ticks(view);
  $(".board").innerHTML = `${scorebug(view)}<div class="lanes">${sideColumn(view, "blue")}${order(view)}${sideColumn(view, "red")}</div>`;
  arrive(view);
  renderPool(view);
}

export function openMove(view: DeskView, index: number) {
  const dialog = $<HTMLDialogElement>("dialog.move-pick");
  const { actions: picks } = view.current;
  const from = picks[index];
  if (!view.canMove || from?.kind !== "pick") return;
  dialog.dataset.index = String(index);
  const choices = ROLES.filter((role) => role !== from.role).map((role) => {
    const other = picks.find((a) => a.side === from.side && a.role === role);
    const label = other ? `${face(other.champion, 30)} Swap with ${esc(other.champion)}` : "Open";
    return `<button type="button" data-to="${role}">${lane(role)}<span>${label}</span></button>`;
  });
  dialog.innerHTML = `<header>${face(from.champion, 36)}<h2 id="move-title">Move ${esc(from.champion)}</h2><button type="button" class="icon-btn" data-action="cancel-move" aria-label="Close">${ICON.close}</button></header>${choices.join("")}`;
  dialog.showModal();
}

export function mountBoard(actions: DeskActions, read: () => DeskView) {
  const dialog = document.createElement("dialog");
  dialog.className = "move-pick";
  dialog.setAttribute("aria-labelledby", "move-title");
  $("#app").append(dialog);
  dialog.addEventListener("click", (ev) => {
    const el = ev.target as HTMLElement;
    const role = el.closest<HTMLButtonElement>("button[data-to]")?.dataset.to as Role | undefined;
    if (role) actions.move(Number(dialog.dataset.index), role);
    if (role || el === dialog || el.closest("[data-action=cancel-move]")) {
      dialog.close();
      if (role) $<HTMLElement>(`[data-move="${dialog.dataset.index}"]`).focus({ preventScroll: true });
    }
  });
  $(".table").addEventListener("click", (ev) => {
    const el = ev.target as HTMLElement;
    const game = el.closest<HTMLElement>(".stephead [data-game]")?.dataset.game;
    if (game) return actions.openGame(Number(game));
    const index = el.closest<HTMLElement>("[data-move]")?.dataset.move;
    if (index) return openMove(read(), Number(index));
    const target = el.closest<HTMLElement>("[data-target]")?.dataset.target as Role | undefined;
    if (target) {
      actions.target(target);
      openPool(target);
      return;
    }
    if (el.closest("[data-action=open-pool]")) openPool();
  });
}
