import { ROLES, ROLE_LABEL, type Catalog, type Champion, type Role } from "./champions.ts";
import { previewCost } from "./cost.ts";
import { $, $$, esc } from "./dom.ts";
import { picksOf, type Action } from "./fearless.ts";
import { face } from "./faces.ts";
import { teamLabel } from "./names.ts";
import { openRole, poolFit, previewPick, type PoolFit } from "./pool-fit.ts";
import { catalogOf } from "./scenario.ts";
import { bestOpen, matches, narrow } from "./search.ts";
import { lane, ICON } from "./svg.ts";
import { resultLine, sideLabel, stepLabel, type DeskActions, type DeskView, type Step } from "./view.ts";
import { hasPool, replyBand, type Room } from "./warroom.ts";

const PHONE = "(max-width: 900px)";
const ROVING = ".grid, .likely ol, .roles";
const ROVE_KEYS = ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"];

interface Tile {
  item: HTMLElement;
  button: HTMLButtonElement;
  comfort: boolean;
  out: string;
}

let query = "";
let roleFilter: Role | null = null;
let comfortOnly = false;
let marked: string | null = null;
let armed: HTMLButtonElement | null = null;
let stocked: Catalog | null = null;
let tiles = new Map<string, Tile>();
let arranged: readonly Champion[] = [];
let step: Step | null = null;
let last: DeskView | null = null;
let fit: PoolFit | null = null;
let caption = "";

const phone = () => window.matchMedia(PHONE).matches;
const sheet = () => $<HTMLDialogElement>("dialog.pool-sheet");
const search = () => $<HTMLInputElement>(".pool .search input");
const isOpen = (name: string) => tiles.get(name)?.button.disabled === false;

function tileState(view: DeskView): (name: string) => { state: string; note: string; corner: string; out: string } {
  const { room, current } = view;
  const locked = new Map<string, number>();
  for (const g of room.series.finishedGames) if (g.number < room.game.number) for (const a of picksOf(g.actions)) locked.set(a.champion, g.number);
  const used = new Map<string, Action>(current.actions.map((a) => [a.champion, a]));
  return (name) => {
    const game = locked.get(name);
    if (game !== undefined) return { state: "locked", note: `Game ${game}`, corner: `G${game}`, out: `${name} is locked, picked in Game ${game}` };
    const a = used.get(name);
    if (a?.kind === "ban") return { state: "banned", note: "Banned", corner: "", out: `${name} is banned` };
    if (a) return { state: `picked ${a.side}`, note: `${sideLabel(a.side)} pick`, corner: "", out: `${name} is already picked` };
    return { state: "open", note: "", corner: "", out: "" };
  };
}

function poolFrame(): string {
  const roles = ROLES.map((r) => `<button type="button" data-role="${r}" aria-pressed="false">${lane(r)}</button>`).join("");
  return `<header class="pool-head"><h2>Champion pool</h2><span class="pool-count"></span>
      <div class="pool-now" data-testid="pool-now"></div>
      <button type="button" class="sheet-btn" data-action="undo-pool" aria-label="Undo last step">${ICON.undo}</button>
      <button type="button" class="sheet-btn" data-action="close-pool" aria-label="Close champion pool">${ICON.close}</button></header>
    <div class="likely" data-testid="likely" hidden><h3></h3><ol></ol></div>
    <div class="pool-find">
      <label class="search">${ICON.search}<input type="search" placeholder="Search champions" aria-label="Search champions" aria-controls="pool-grid" autocomplete="off" spellcheck="false" enterkeyhint="go"><kbd>/</kbd></label>
      <div class="roles" role="toolbar" aria-label="Filter champions">${roles}<button type="button" data-comfort aria-pressed="false">Comfort</button></div>
    </div>
    <p class="pool-stat" aria-live="polite"></p>
    <div class="grid-scroll"><ol class="grid" id="pool-grid" data-testid="pool-grid"></ol><p class="none" hidden><span></span><button type="button" class="btn small" data-action="clear-search">Clear search</button></p></div>`;
}

function stock(catalog: Catalog) {
  if (stocked === catalog) return;
  stocked = catalog;
  arranged = catalog.champions;
  marked = null;
  const grid = $<HTMLElement>(".pool .grid");
  grid.innerHTML = catalog.champions
    .map((c) => `<li data-champ="${esc(c.name)}"><button type="button" class="tile" id="tile-${c.id}" data-champ="${esc(c.name)}">${face(c.name, 40)}<b class="nm">${esc(c.name)}</b><small></small><i class="corner"></i></button></li>`)
    .join("");
  tiles = new Map($$<HTMLElement>("li", grid).map((item) => [item.dataset.champ!, { item, button: $<HTMLButtonElement>("button", item), comfort: false, out: "" }]));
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

function mark(name: string | null) {
  armed?.classList.remove("armed");
  armed = null;
  if (marked) tiles.get(marked)?.button.classList.remove("match");
  marked = name;
  const input = search();
  const button = name ? tiles.get(name)?.button : undefined;
  if (button) {
    button.classList.add("match");
    button.scrollIntoView({ block: "nearest" });
    input.setAttribute("aria-activedescendant", button.id);
  } else input.removeAttribute("aria-activedescendant");
  say();
}

function say(button?: HTMLButtonElement) {
  if (!last) return;
  const tile = button ?? armed ?? (marked ? tiles.get(marked)?.button : null);
  const name = tile?.dataset.champ;
  const role = (tile?.dataset.role as Role | undefined) ?? fit?.role ?? undefined;
  const after = name && !tile?.disabled ? previewPick(last, name, role) : null;
  const preview = previewCost(last, after);
  const summary = $(".pool-now p");
  if (summary) {
    summary.classList.toggle("show-cost", !!preview);
    summary.textContent = preview || resultLine(last);
  }
  const found = stocked && query.trim() ? matches(stocked, query)[0] : undefined;
  const out = found && found.rank <= 1 ? tiles.get(found.champion.name)?.out : "";
  const enter = marked && step ? `Enter ${step.kind === "ban" ? "bans" : "picks"} ${marked}` : "";
  const stat = $(".pool-stat");
  stat.classList.toggle("show-cost", !!preview);
  if (armed) stat.textContent = `Tap ${name} again to pick${phone() ? "" : ` · ${preview}`}`;
  else if (preview && !phone()) stat.textContent = `${name === marked ? enter : name} · ${preview}`;
  else stat.textContent = enter || out || caption;
}

function applyFilter() {
  if (!stocked) return;
  const searching = query.trim() !== "";
  const fits = (c: Champion) => (roleFilter === null || (fit?.plays(c, roleFilter) ?? (c.role === roleFilter || c.flex.includes(roleFilter)))) && (!comfortOnly || tiles.get(c.name)!.comfort);
  const shown = narrow(matches(stocked, query), fits);
  const order = searching ? shown.map((m) => m.champion) : stocked.champions.filter(fits);
  for (const { item } of tiles.values()) item.hidden = true;
  for (const c of order) tiles.get(c.name)!.item.hidden = false;
  const sequence = searching ? order : stocked.champions;
  if (searching || arranged !== sequence) $(".pool .grid").append(...sequence.map((c) => tiles.get(c.name)!.item));
  arranged = sequence;
  for (const b of $$<HTMLElement>(".pool .roles [data-role]")) b.setAttribute("aria-pressed", String(b.dataset.role === roleFilter));
  $(".pool .roles [data-comfort]").setAttribute("aria-pressed", String(comfortOnly));
  const none = $<HTMLElement>(".pool .none");
  none.hidden = order.length > 0;
  const within = [comfortOnly ? "the comfort pool" : "", roleFilter ? ROLE_LABEL[roleFilter] : ""].filter(Boolean).join(", ");
  $("span", none).textContent = searching ? `No champion matches “${query.trim()}”${within ? ` in ${within}` : ""}.` : `No champion in ${within || "this pool"}.`;
  $("button", none).textContent = searching ? "Clear search" : "Show all";
  settle($(".pool .grid"));
  mark(shown.length && step ? bestOpen(shown, isOpen) : null);
}

function stat(room: Room, { seat, team }: PoolFit) {
  const name = teamLabel(room.series, team.id).name;
  const games = (champion: string) => (room.record ? ROLES.reduce((sum, r) => sum + (room.record!.world.played[team.id][r][champion] ?? 0), 0) : 0);
  const text = room.record ? `Numbers are ${name} games on the champion` : hasPool(room, seat) ? `“In pool” marks ${name} comfort picks` : `No comfort pool entered for ${name}`;
  return { name, games, text };
}

function sheetHead(view: DeskView) {
  const on = view.step;
  $(".pool-now").innerHTML = on
    ? `<h2 class="${on.side}"><i class="step-dot"></i>${stepLabel(on)}<span>${esc(teamLabel(view.series, on.team.id).name)}</span></h2><p>${esc(resultLine(view))}</p>`
    : "";
  $<HTMLButtonElement>("[data-action=undo-pool]").disabled = !view.editable || view.current.actions.length === 0;
}

function renderLikely({ room, current, step: on, editable, review }: DeskView) {
  const likely = $<HTMLElement>(".pool .likely");
  likely.hidden = !room.record || review;
  if (likely.hidden) return;
  const rival = teamLabel(room.series, room.series.teamB).name;
  const { response, responseStep } = current.projection;
  const theirs = on !== null && on.index === responseStep;
  $("h3", likely).textContent = `${rival} likely ${theirs ? "picks" : "next pick"}`;
  $("ol", likely).innerHTML = response.length
    ? response
      .map((c) => `<li><button type="button" class="tile likely-tile${c.p === null ? " thin" : ""}" data-champ="${esc(c.champion)}" data-role="${c.role}"${editable && theirs ? "" : " disabled"} aria-label="${esc(c.champion)}, ${ROLE_LABEL[c.role]}, ${replyBand(c)}">${face(c.champion, 40)}<b class="nm">${esc(c.champion)}</b><small>${replyBand(c)}</small></button></li>`)
      .join("")
    : `<li class="likely-done">All ${esc(rival)} picks are in</li>`;
  settle($("ol", likely));
}

export function renderPool(view: DeskView) {
  const { room, editable } = view;
  last = view;
  fit = poolFit(view, roleFilter);
  const catalog = catalogOf(room.series);
  stock(catalog);
  step = editable ? view.step : null;
  const stateOf = tileState(view);
  const team = fit ? stat(room, fit) : null;
  let open = 0;
  for (const c of catalog.champions) {
    const tile = tiles.get(c.name)!;
    const { state, note, corner, out } = stateOf(c.name);
    const games = team?.games(c.name) ?? 0;
    tile.comfort = fit?.comfort(c.name) ?? false;
    tile.out = out;
    if (state === "open") open += 1;
    tile.button.className = `tile ${state}${tile.comfort ? " comfort" : ""}`;
    tile.button.disabled = state !== "open" || !step;
    const extra = games ? ` · ${games}` : "";
    $("small", tile.button).textContent = note || (!room.record && tile.comfort ? "In pool" : `${ROLE_LABEL[c.role]}${extra}`);
    $(".corner", tile.button).textContent = corner;
    const spoken = note ? note.toLowerCase() : games ? `${games} ${team!.name} games` : tile.comfort ? `in the ${team!.name} pool` : "";
    tile.button.setAttribute("aria-label", [c.name, ROLE_LABEL[c.role], spoken].filter(Boolean).join(", "));
  }
  $(".pool-count").textContent = `${open} open`;
  caption = team?.text ?? "";
  renderLikely(view);
  sheetHead(view);
  applyFilter();
  if (sheet().open && !step) sheet().close();
}

export function openPool(role: Role | null = null) {
  roleFilter = role;
  if (last) renderPool(last);
  if (!phone()) {
    search().focus();
    return;
  }
  if (sheet().open) return;
  sheet().showModal();
  $<HTMLElement>(".pool .grid-scroll").scrollTop = 0;
}

export function resetPoolFilter() {
  query = "";
  roleFilter = null;
  comfortOnly = false;
  search().value = "";
}

function onSearchKey(ev: KeyboardEvent, actions: DeskActions) {
  if (ev.isComposing || ev.altKey || ev.ctrlKey || ev.metaKey) return;
  if (ev.key === "Enter") {
    ev.preventDefault();
    if (!marked || !isOpen(marked)) return;
    actions.play(marked, fit?.role ?? undefined);
    $<HTMLElement>(".pool .grid-scroll").scrollTop = 0;
    search().focus();
    return;
  }
  if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
  ev.preventDefault();
  const names = reachable($(".pool .grid")).map((b) => b.dataset.champ!);
  const at = marked ? names.indexOf(marked) : -1;
  const to = ev.key === "ArrowDown" ? Math.min(at + 1, names.length - 1) : Math.max(at - 1, 0);
  if (names.length) mark(names[to]);
}

export function mountPool(actions: DeskActions) {
  $("#app").insertAdjacentHTML("beforeend", `<dialog class="pool-sheet" aria-label="Champion pool"></dialog>`);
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

  // WHY: WebKit can report a touch as a mouse click after a touch pointerdown.
  let touch = false;
  pool.addEventListener("pointerdown", (ev) => {
    touch = ev.pointerType === "touch";
  });
  pool.addEventListener("click", (ev) => {
    const tap = ev.pointerType === "touch" || (ev.detail > 0 && (touch || phone()));
    touch = false;
    const el = ev.target as HTMLElement;
    const tile = el.closest<HTMLButtonElement>(".tile");
    if (tile && !tile.disabled) {
      if (tap && step?.kind === "pick" && last?.current.pools.next && fit && (hasPool(last.room, "us") || hasPool(last.room, "them")) && tile !== armed) {
        armed?.classList.remove("armed");
        armed = tile;
        armed.classList.add("armed");
        say(tile);
        return;
      }
      actions.play(tile.dataset.champ!, (tile.dataset.role as Role | undefined) ?? fit?.role ?? undefined);
      $<HTMLElement>(".grid-scroll", pool).scrollTop = 0;
      if (ev.detail === 0) $<HTMLElement>(`.grid .tile[tabindex="0"]`, pool)?.focus();
      return;
    }
    const role = el.closest<HTMLElement>(".roles [data-role]")?.dataset.role as Role | undefined;
    if (role) {
      roleFilter = roleFilter === role ? null : role;
      if (last?.step?.kind === "pick" && last.editable) actions.target(openRole(last, roleFilter));
      else if (last) renderPool(last);
      return;
    }
    if (el.closest("[data-comfort]")) {
      comfortOnly = !comfortOnly;
      applyFilter();
      return;
    }
    if (el.closest("[data-action=clear-search]")) {
      resetPoolFilter();
      if (last?.target) actions.target(null);
      else if (last) renderPool(last);
    }
    if (el.closest("[data-action=undo-pool]")) actions.undo();
    if (el.closest("[data-action=close-pool]")) sheet().close();
  });
  pool.addEventListener("pointerover", (ev) => {
    if (ev.pointerType !== "mouse") return;
    const tile = (ev.target as HTMLElement).closest<HTMLButtonElement>(".tile:enabled");
    if (tile && !tile.contains(ev.relatedTarget as Node | null)) say(tile);
  });
  pool.addEventListener("pointerout", (ev) => {
    if (ev.pointerType !== "mouse") return;
    const tile = (ev.target as HTMLElement).closest(".tile");
    if (tile && !tile.contains(ev.relatedTarget as Node | null)) say();
  });
  pool.addEventListener("focusout", (ev) => {
    if ((ev.target as HTMLElement).matches(".tile")) say();
  });
  pool.addEventListener("focusin", (ev) => {
    const at = (ev.target as HTMLElement).closest<HTMLButtonElement>("button");
    const group = at?.closest(ROVING);
    if (at?.matches(".tile")) say(at);
    if (group) for (const b of $$<HTMLButtonElement>("button", group)) b.tabIndex = b === at ? 0 : -1;
  });
  pool.addEventListener("keydown", (ev) => {
    const at = (ev.target as HTMLElement).closest<HTMLButtonElement>("button");
    const group = at?.closest(ROVING);
    if (!at || !group || !ROVE_KEYS.includes(ev.key) || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    ev.preventDefault();
    neighbour(reachable(group), at, ev.key)?.focus();
  });
  search().addEventListener("input", (ev) => {
    query = (ev.target as HTMLInputElement).value;
    applyFilter();
  });
  search().addEventListener("keydown", (ev) => onSearchKey(ev, actions));
  sheet().addEventListener("click", (ev) => {
    if (ev.target === sheet()) sheet().close();
  });
  window.addEventListener("keydown", (ev) => {
    if (ev.key !== "/" || ev.altKey || ev.ctrlKey || ev.metaKey || phone()) return;
    if ((ev.target as HTMLElement).closest("input, textarea, dialog")) return;
    ev.preventDefault();
    search().focus();
  });
}
