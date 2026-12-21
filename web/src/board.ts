import { CHAMPIONS, ROLES, ROLE_LABEL, type Role } from "./champions.ts";
import { $, $$, esc } from "./dom.ts";
import { DRAFT_ORDER, other, picksOf, stepSide, type Action, type Side } from "./fearless.ts";
import { TEAMS, teamById } from "./history.ts";
import { teamLabel } from "./names.ts";
import { score, sideTeam } from "./scenario.ts";
import { sigil } from "./sigils.ts";
import { glyph, ICON } from "./svg.ts";
import { sideLabel, stepLabel, type DeskActions, type DeskView, type Swap } from "./view.ts";
import { replyBand } from "./warroom.ts";

const PHONE = "(max-width: 900px)";
const PHASE_STARTS = [6, 12, 16];
const PITCH = 14;
const PHASE_GAP = 8;
const EDGE = 12;
const RAIL: Record<Side, number> = { blue: 32, red: 56 };
const ROVING = ".grid, .likely ol, .roles";
const ROVE_KEYS = ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"];

let query = "";
let roleFilter: Role | null = null;
let shown: { game: number; line: string | null; set: number } | null = null;

const phone = () => window.matchMedia(PHONE).matches;
const sheet = () => $<HTMLDialogElement>("dialog.pool-sheet");

function stepHead(view: DeskView): string {
  const { room, step, current, series, review } = view;
  const n = room.game.number;
  const head = (cls: string, title: string, sub: string, meta: string, extra = "", setup = "") =>
    `<div class="step-now ${cls}"><i class="step-dot"></i><h1 data-testid="hero-title">${esc(title)}<span>${esc(sub)}</span></h1></div>${setup}<p class="step-meta">${esc(meta)}</p>${extra}`;
  if (review) {
    const played = series.finishedGames[n - 1];
    const winner = teamLabel(series, sideTeam(played, played.winner).id);
    const tally = score(series).join("–");
    const back = series.game ? `<button type="button" class="btn small next-game" data-game="${series.game.number}">Back to Game ${series.game.number}</button>` : "";
    return head(played.winner, `Game ${n}`, `${winner.name} won`, series.game ? "Locked" : `Series complete · ${tally}`, back);
  }
  const line = current.letter ? ` · Line ${current.letter}` : "";
  if (!step) return head("ready", "Draft complete", `Game ${n}`, `20 of 20 set${line}`);
  const choose = view.editable ? `<button type="button" class="btn small choose" data-action="open-pool">Choose champion</button>` : "";
  const setup = view.assignable
    ? `<div class="setup" role="group" aria-label="Game ${n} sides and first pick" data-testid="setup"><button type="button" class="btn small" data-swap="sides">Swap sides</button><button type="button" class="btn small" data-swap="firstPick">Swap first pick</button></div>`
    : "";
  return head(step.side, stepLabel(step), teamLabel(series, step.team.id).name, `Game ${n} · Step ${step.index + 1} of 20${line}`, choose, setup);
}

function ticks(view: DeskView): string {
  const { room, current, step } = view;
  const items = DRAFT_ORDER.map((order, i) => {
    const state = step?.index === i ? "lit" : i < current.actions.length ? "done" : "todo";
    return `<li class="${stepSide(i, room.game.firstPick)} t-${order.kind} ${state}"></li>`;
  });
  return `<ol class="ticks" aria-hidden="true">${items.join("")}</ol>`;
}

function scorebug(view: DeskView): string {
  const { room } = view;
  const [a, b] = score(room.series);
  const team = (side: Side) => {
    const id = sideTeam(room.game, side).id;
    const label = teamLabel(room.series, id);
    const yours = id === room.series.teamA ? `<span class="you">Your team</span>` : "";
    const notes = [label.roster ? `${label.roster} roster` : "", room.game.firstPick === side ? "First pick" : ""].filter(Boolean).map((note) => `<span>${esc(note)}</span>`).join("");
    return `<div class="team ${side}"><span class="side-tag">${sideLabel(side)}</span><b class="team-name">${esc(label.name)}</b><span class="team-notes">${yours}${notes}</span></div>`;
  };
  const wins = (side: Side) => (sideTeam(room.game, side).id === room.series.teamA ? a : b);
  return `<div class="scorebug">${team("blue")}<div class="score" aria-label="Series score, blue ${wins("blue")}, red ${wins("red")}"><b>${wins("blue")}</b><span>G${room.game.number}</span><b>${wins("red")}</b></div>${team("red")}</div>`;
}

function sideColumn(view: DeskView, side: Side): string {
  const { room, current, step, editable } = view;
  const set = current.actions.length;
  const all = current.projection.actions.map((a, i) => ({ a, i })).filter(({ a }) => a.side === side);
  const acting = editable && step?.side === side;
  const bans = all
    .filter(({ a }) => a.kind === "ban")
    .map(({ a, i }) => {
      const lit = step?.index === i;
      const state = i < set ? "set" : "ghost";
      const body = `${sigil(a.champion, 30)}<span class="nm">${esc(a.champion)}</span>`;
      const label = `${esc(a.champion)} · ${i < set ? "banned" : "projected ban"}`;
      return `<li class="ban ${state}${lit ? " lit" : ""}" data-step="${i}" title="${label}">${body}</li>`;
    })
    .join("");
  const picks = all.filter(({ a }) => a.kind === "pick");
  const slots = ROLES.map((role) => {
    const { a, i } = picks.find(({ a }) => a.role === role)!;
    const lit = step?.kind === "pick" && step.side === side && step.role === role;
    const state = i < set ? "set" : "ghost";
    const status = i < set ? `Pick ${picks.findIndex((p) => p.i === i) + 1}` : lit ? "Picking now" : "Projected";
    const body = `<span class="slot-role">${glyph(role, 12)}<i>${ROLE_LABEL[role]}</i></span>${sigil(a.champion, 38)}<span class="slot-main"><b class="nm">${esc(a.champion)}</b><small>${status}</small></span>`;
    const open = acting && step?.kind === "pick" && i >= set;
    return `<li class="slot ${state}${lit ? " lit" : ""}" data-step="${i}">${open ? `<button type="button" data-target="${role}" aria-label="Pick ${ROLE_LABEL[role]} now, projected ${esc(a.champion)}">${body}</button>` : `<div>${body}</div>`}</li>`;
  }).join("");
  const yours = sideTeam(room.game, side).id === room.series.teamA;
  return `<div class="side ${side}${yours ? " yours" : ""}"><ol class="bans" aria-label="${sideLabel(side)} bans">${bans}</ol><ol class="slots" aria-label="${sideLabel(side)} picks">${slots}</ol></div>`;
}

function order(view: DeskView): string {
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

function tileState(view: DeskView): (name: string) => { state: string; note: string; corner: string } {
  const { room, current } = view;
  const locked = new Map<string, number>();
  for (const g of room.series.finishedGames) if (g.number < room.game.number) for (const a of picksOf(g.actions)) locked.set(a.champion, g.number);
  const used = new Map<string, Action>(current.actions.map((a) => [a.champion, a]));
  return (name) => {
    const game = locked.get(name);
    if (game !== undefined) return { state: "locked", note: `Game ${game}`, corner: `G${game}` };
    const a = used.get(name);
    if (a?.kind === "ban") return { state: "banned", note: "Banned", corner: "" };
    if (a) return { state: `picked ${a.side}`, note: `${sideLabel(a.side)} pick`, corner: "" };
    return { state: "open", note: "", corner: "" };
  };
}

function poolFrame(): string {
  const tiles = CHAMPIONS.map((c) => `<li data-champ="${c.name}"><button type="button" class="tile" data-champ="${c.name}">${sigil(c.name, 40)}<b class="nm">${c.name}</b><small></small><i class="corner"></i></button></li>`).join("");
  const roles = ROLES.map((r) => `<button type="button" data-role="${r}" aria-pressed="false">${glyph(r, 11)}<span>${ROLE_LABEL[r]}</span></button>`).join("");
  return `<header class="pool-head"><h2>Champion pool</h2><span class="pool-count"></span><button type="button" class="sheet-close" data-action="close-pool" aria-label="Close champion pool">${ICON.close}</button></header>
    <div class="likely" data-testid="likely" hidden><h3></h3><ol></ol></div>
    <div class="pool-find">
      <label class="search">${ICON.search}<input type="search" placeholder="Search champions" aria-label="Search champions" autocomplete="off" spellcheck="false"></label>
      <div class="roles" role="toolbar" aria-label="Filter by role">${roles}</div>
    </div>
    <p class="pool-stat"></p>
    <div class="grid-scroll"><ol class="grid" data-testid="pool-grid">${tiles}</ol><p class="none" hidden><span></span><button type="button" class="btn small" data-action="clear-search">Clear search</button></p></div>`;
}

const reachable = (group: Element) => $$<HTMLButtonElement>("button", group).filter((b) => !b.disabled && !b.closest("[hidden]"));

function settle(group: Element) {
  const all = $$<HTMLButtonElement>("button", group);
  const held = all.findIndex((b) => b.tabIndex === 0);
  const open = reachable(group);
  const stop = open.find((b) => all.indexOf(b) >= held) ?? open.at(-1);
  for (const b of all) b.tabIndex = b === stop ? 0 : -1;
}

function neighbour(open: HTMLButtonElement[], from: HTMLButtonElement, key: string): HTMLButtonElement | undefined {
  if (key === "Home") return open[0];
  if (key === "End") return open.at(-1);
  const forward = key === "ArrowRight" || key === "ArrowDown" ? 1 : -1;
  if (key === "ArrowRight" || key === "ArrowLeft") return open[open.indexOf(from) + forward];
  const left = from.getBoundingClientRect().left;
  const column = open.filter((b) => Math.abs(b.getBoundingClientRect().left - left) < 1);
  return column[column.indexOf(from) + forward];
}

function applyFilter() {
  const q = query.trim().toLowerCase();
  let visible = 0;
  for (const li of $$<HTMLElement>(".grid > li")) {
    const c = CHAMPIONS.find((x) => x.name === li.dataset.champ)!;
    const match = c.name.toLowerCase().includes(q) && (roleFilter === null || c.role === roleFilter || c.flex.includes(roleFilter));
    li.hidden = !match;
    if (match) visible += 1;
  }
  for (const b of $$<HTMLElement>(".roles button")) b.setAttribute("aria-pressed", String(b.dataset.role === roleFilter));
  const none = $<HTMLElement>(".pool .none");
  none.hidden = visible > 0;
  $("span", none).textContent = q ? `No champion matches “${query.trim()}”${roleFilter ? ` in ${ROLE_LABEL[roleFilter]}` : ""}.` : "No champion in this role.";
  settle($(".pool .grid"));
}

function renderPool(view: DeskView) {
  const { room, world, step, current, editable } = view;
  const stateOf = tileState(view);
  const statTeam = step ? (step.kind === "pick" ? step.team : sideTeam(room.game, other(step.side))) : null;
  const statName = statTeam ? teamLabel(room.series, statTeam.id).name : "";
  const games = (name: string) => (statTeam ? ROLES.reduce((sum, r) => sum + (world.played[statTeam.id]?.[r][name] ?? 0), 0) : 0);
  let open = 0;
  for (const c of CHAMPIONS) {
    const tile = $<HTMLButtonElement>(`.grid .tile[data-champ="${c.name}"]`);
    const { state, note, corner } = stateOf(c.name);
    const played = games(c.name);
    if (state === "open") open += 1;
    tile.className = `tile ${state}`;
    tile.disabled = state !== "open" || !editable || !step;
    $("small", tile).textContent = note || (played ? `${ROLE_LABEL[c.role]} · ${played}` : ROLE_LABEL[c.role]);
    $(".corner", tile).textContent = corner;
    tile.setAttribute("aria-label", `${c.name}, ${ROLE_LABEL[c.role]}${note ? `, ${note.toLowerCase()}` : played && statTeam ? `, ${played} ${statName} games` : ""}`);
  }
  $(".pool-count").textContent = `${open} open`;
  $(".pool-stat").textContent = statTeam ? `Numbers are ${statName} games on the champion` : "";
  const likely = $<HTMLElement>(".pool .likely");
  const answers = step?.kind === "pick" && step.side !== room.us && current.projection.responseStep === step.index ? current.projection.response : [];
  likely.hidden = answers.length === 0;
  if (answers.length && step) {
    $("h3", likely).textContent = `${teamLabel(room.series, step.team.id).name} likely picks`;
    $("ol", likely).innerHTML = answers
      .map((c) => `<li><button type="button" class="tile likely-tile${c.p === null ? " thin" : ""}" data-champ="${esc(c.champion)}" data-role="${c.role}"${editable ? "" : " disabled"} aria-label="${esc(c.champion)}, ${ROLE_LABEL[c.role]}, ${replyBand(c)}">${sigil(c.champion, 40)}<b class="nm">${esc(c.champion)}</b><small>${replyBand(c)}</small></button></li>`)
      .join("");
    settle($("ol", likely));
  }
  applyFilter();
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

function teamOptions(seat: "teamA" | "teamB", chosen: string, taken: string): string {
  return TEAMS.map((t) => `<label class="team-opt"><input type="radio" name="${seat}" value="${t.id}"${t.id === chosen ? " checked" : ""}${t.id === taken ? " disabled" : ""}><span class="crest">${esc(t.tag)}</span><span class="tn">${esc(t.name)}</span></label>`).join("");
}

function nameField(seat: "nameA" | "nameB", who: string, value = ""): string {
  return `<input class="team-name-input" type="text" name="${seat}" value="${esc(value)}" maxlength="32" placeholder="Team name (optional)" aria-label="${who} name (optional)" autocomplete="off" spellcheck="false">`;
}

export function openNewSeries(view: DeskView) {
  const { teamA, teamB, nameA, nameB } = view.series;
  const sides = (name: string, legend: string, suffix: string) =>
    `<fieldset class="seg"><legend>${legend}</legend>${(["blue", "red"] as const).map((s, i) => `<label class="seg-opt ${s}"><input type="radio" name="${name}" value="${s}"${i === 0 ? " checked" : ""}><span>${sideLabel(s)}${suffix}</span></label>`).join("")}</fieldset>`;
  const dialog = $<HTMLDialogElement>("dialog.new-series");
  dialog.innerHTML = `<form method="dialog" data-testid="new-series">
    <header><div><h2>New series</h2><p>Best of five · Fearless draft</p></div><button type="button" class="icon-btn" data-action="close-picker" aria-label="Close">${ICON.close}</button></header>
    <div class="picker-body">
      <div class="picker-teams">
        <fieldset class="team-list"><legend>Your team</legend>${teamOptions("teamA", teamA, teamB)}${nameField("nameA", "Your team", nameA)}</fieldset>
        <fieldset class="team-list"><legend>Opponent</legend>${teamOptions("teamB", teamB, teamA)}${nameField("nameB", "Opponent", nameB)}</fieldset>
      </div>
      <p class="picker-note">A name only relabels the team. Its picks and numbers still come from the invented roster you select.</p>
      <div class="picker-sides">${sides("firstSide", "Your side in Game 1", " side")}${sides("firstPick", "First pick in Game 1", " side")}</div>
    </div>
    <footer><button type="button" class="btn quiet" data-action="close-picker">Cancel</button><button type="submit" class="btn primary" data-testid="start-series">Start series</button></footer>
  </form>`;
  dialog.showModal();
}

function openPool() {
  if (phone()) {
    if (sheet().open) return;
    sheet().showModal();
    $<HTMLElement>(".pool .grid-scroll").scrollTop = 0;
  } else $<HTMLInputElement>(".pool .search input").focus();
}

export function mountBoard(actions: DeskActions) {
  const app = $<HTMLElement>("#app");
  app.insertAdjacentHTML("beforeend", `<dialog class="pool-sheet" aria-label="Champion pool"></dialog><dialog class="new-series" aria-label="New series"></dialog>`);
  const pool = document.createElement("section");
  pool.className = "pool";
  pool.setAttribute("aria-label", "Champion pool");
  pool.dataset.testid = "pool";
  pool.innerHTML = poolFrame();
  settle($(".roles", pool));
  const media = window.matchMedia(PHONE);
  const dock = () => {
    (media.matches ? sheet() : $(".pool-dock")).append(pool);
    if (!media.matches && sheet().open) sheet().close();
  };
  media.addEventListener("change", dock);
  dock();

  $(".table").addEventListener("click", (ev) => {
    const el = ev.target as HTMLElement;
    const game = el.closest<HTMLElement>(".stephead [data-game]")?.dataset.game;
    if (game) return actions.openGame(Number(game));
    const swap = el.closest<HTMLElement>(".stephead [data-swap]")?.dataset.swap as Swap | undefined;
    if (swap) {
      actions.swap(swap);
      $<HTMLElement>(`.stephead [data-swap="${swap}"]`)?.focus();
      return;
    }
    const target = el.closest<HTMLElement>("[data-target]")?.dataset.target as Role | undefined;
    if (target) {
      roleFilter = target;
      actions.target(target);
      openPool();
      return;
    }
    if (el.closest("[data-action=open-pool]")) openPool();
  });

  pool.addEventListener("click", (ev) => {
    const el = ev.target as HTMLElement;
    const tile = el.closest<HTMLButtonElement>(".tile");
    if (tile && !tile.disabled) {
      if (sheet().open) sheet().close();
      actions.play(tile.dataset.champ!, tile.dataset.role as Role | undefined);
      if (ev.detail === 0) $<HTMLElement>(`.grid .tile[tabindex="0"]`, pool)?.focus();
      return;
    }
    const role = el.closest<HTMLElement>(".roles [data-role]")?.dataset.role as Role | undefined;
    if (role) {
      roleFilter = roleFilter === role ? null : role;
      applyFilter();
      return;
    }
    if (el.closest("[data-action=clear-search]")) {
      query = "";
      roleFilter = null;
      $<HTMLInputElement>(".search input", pool).value = "";
      applyFilter();
    }
    if (el.closest("[data-action=close-pool]")) sheet().close();
  });
  pool.addEventListener("focusin", (ev) => {
    const at = (ev.target as HTMLElement).closest<HTMLButtonElement>("button");
    const group = at?.closest(ROVING);
    if (group) for (const b of $$<HTMLButtonElement>("button", group)) b.tabIndex = b === at ? 0 : -1;
  });
  pool.addEventListener("keydown", (ev) => {
    const at = (ev.target as HTMLElement).closest<HTMLButtonElement>("button");
    const group = at?.closest(ROVING);
    if (!at || !group || !ROVE_KEYS.includes(ev.key) || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    ev.preventDefault();
    neighbour(reachable(group), at, ev.key)?.focus();
  });
  $<HTMLInputElement>(".search input", pool).addEventListener("input", (ev) => {
    query = (ev.target as HTMLInputElement).value;
    applyFilter();
  });
  sheet().addEventListener("click", (ev) => {
    if (ev.target === sheet()) sheet().close();
  });

  const picker = $<HTMLDialogElement>("dialog.new-series");
  picker.addEventListener("change", () => {
    const pickedA = $<HTMLInputElement>("input[name=teamA]:checked", picker).value;
    const pickedB = $<HTMLInputElement>("input[name=teamB]:checked", picker).value;
    for (const input of $$<HTMLInputElement>("input[name=teamA]", picker)) input.disabled = input.value === pickedB;
    for (const input of $$<HTMLInputElement>("input[name=teamB]", picker)) input.disabled = input.value === pickedA;
  });
  picker.addEventListener("click", (ev) => {
    if (ev.target === picker || (ev.target as HTMLElement).closest("[data-action=close-picker]")) picker.close();
  });
  picker.addEventListener("submit", () => {
    const form = new FormData($<HTMLFormElement>("form", picker));
    const value = (name: string) => String(form.get(name));
    actions.newSeries({ teamA: teamById(value("teamA")).id, teamB: teamById(value("teamB")).id, nameA: value("nameA"), nameB: value("nameB"), firstSide: value("firstSide") as Side, firstPick: value("firstPick") as Side });
  });
}

export function resetPoolFilter() {
  query = "";
  roleFilter = null;
  $<HTMLInputElement>(".pool .search input").value = "";
}
