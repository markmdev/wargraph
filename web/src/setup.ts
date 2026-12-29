import { ROLES, ROLE_LABEL, type Role } from "./champions.ts";
import { $, $$, esc } from "./dom.ts";
import { face } from "./faces.ts";
import type { Side } from "./fearless.ts";
import { LEAGUE } from "./league.ts";
import { createOwnSeries, EMPTY_POOLS, type OwnTeams } from "./own.ts";
import { matches, readNames } from "./search.ts";
import { isShowcase } from "./showcase.ts";
import { glyph, ICON, lane } from "./svg.ts";
import { COMFORT_MEANING } from "./warroom.ts";
import { sideLabel, type DeskActions, type DeskView } from "./view.ts";

type Seat = "A" | "B";
type Slots = (string | null)[];
type Cell = { kind: "pool"; seat: Seat; role: Role } | { kind: "picks"; seat: Seat; game: number };

interface Played {
  side: Side;
  won: Seat;
  picks: Record<Seat, Slots>;
}

interface Form {
  editing: boolean;
  source: OwnTeams["pools"] | undefined;
  names: Record<Seat, string>;
  pools: Record<Seat, Record<Role, string[]>>;
  side: Side;
  firstPick: Side;
  played: Played[];
  cell: Cell;
}

const SEATS: readonly Seat[] = ["A", "B"];
const PLACEHOLDER: Record<Seat, string> = { A: "Your team", B: "Opponent" };
const WIDE = "(min-width: 901px)";
const MOST_PLAYED = 4;
const CELL_FACES = 5;

let form: Form | null = null;
let newDraft: Form | null = null;
let edits: Form | null = null;

function remember(f: Form) {
  if (f.editing) edits = f;
  else newDraft = f;
}

const dialog = () => $<HTMLDialogElement>("dialog.setup");
const copyPools = (pools: Readonly<Record<Role, readonly string[]>>): Record<Role, string[]> =>
  ({ TOP: [...pools.TOP], JNG: [...pools.JNG], MID: [...pools.MID], BOT: [...pools.BOT], SUP: [...pools.SUP] });
const teamName = (f: Form, seat: Seat) => f.names[seat].trim() || PLACEHOLDER[seat];
const cellKey = (c: Cell) => (c.kind === "pool" ? `pool.${c.seat}.${c.role}` : `picks.${c.seat}.${c.game}`);
const emptySlots = (): Slots => ROLES.map(() => null);

function readCell(key: string): Cell {
  const [kind, seat, at] = key.split(".");
  if (seat !== "A" && seat !== "B") throw new Error(`Unknown setup cell ${key}`);
  if (kind === "picks") return { kind, seat, game: Number(at) };
  const role = ROLES.find((r) => r === at);
  if (!role) throw new Error(`Unknown setup cell ${key}`);
  return { kind: "pool", seat, role };
}

function choice(name: string, legend: string, options: { value: string; text: string; cls?: string }[], chosen: string): string {
  return `<fieldset class="seg"><legend>${legend}</legend><div>${options.map((o) => `<label class="seg-opt ${o.cls ?? ""}"><input type="radio" name="${name}" value="${o.value}"${o.value === chosen ? " checked" : ""}><span>${o.text}</span></label>`).join("")}</div></fieldset>`;
}

const sideChoice = (name: string, legend: string, chosen: Side) =>
  choice(name, legend, (["blue", "red"] as const).map((s) => ({ value: s, text: sideLabel(s), cls: s })), chosen);

function cellButton(f: Form, cell: Cell): string {
  const on = cellKey(cell) === cellKey(f.cell);
  const key = `data-cell="${cellKey(cell)}" aria-pressed="${on}"`;
  if (cell.kind === "picks") {
    const slots = f.played[cell.game].picks[cell.seat];
    const body = slots.map((name, i) => (name ? face(name, 26) : `<span class="vacant">${glyph(ROLES[i], 10)}</span>`)).join("");
    return `<button type="button" class="cell" ${key} aria-label="${esc(teamName(f, cell.seat))} picks in Game ${cell.game + 1}: ${slots.filter((n) => n !== null).map(esc).join(", ") || "none"}">${body}</button>`;
  }
  const pool = f.pools[cell.seat][cell.role];
  const shown = pool.length > CELL_FACES ? pool.slice(0, CELL_FACES - 1) : pool;
  const body = pool.length ? `${shown.map((name) => face(name, 26)).join("")}${pool.length > shown.length ? `<small>+${pool.length - shown.length}</small>` : ""}` : `<span class="add">Add</span>`;
  return `<button type="button" class="cell" ${key} aria-label="${esc(teamName(f, cell.seat))} ${ROLE_LABEL[cell.role]} pool: ${pool.map(esc).join(", ") || "empty"}">${body}</button>`;
}

function seatHeads(f: Form): string {
  return `<span></span>${SEATS.map((seat) => `<b data-name="${seat}">${esc(teamName(f, seat))}</b>`).join("")}`;
}

function poolRows(f: Form): string {
  return seatHeads(f) + ROLES.map((role) => `<span class="row-name">${lane(role)}</span>${SEATS.map((seat) => cellButton(f, { kind: "pool", seat, role })).join("")}`).join("");
}

function playedRows(f: Form): string {
  return f.played
    .map((game, i) => {
      const winners = SEATS.map((seat) => ({ value: seat, text: `<span data-name="${seat}">${esc(teamName(f, seat))}</span>` }));
      return `<div class="played"><h4>Game ${i + 1}</h4>
        ${choice(`won.${i}`, "Winner", winners, game.won)}${sideChoice(`side.${i}`, "Your side", game.side)}
        <div class="matrix picks">${SEATS.map((seat) => `<b data-name="${seat}">${esc(teamName(f, seat))}</b>`).join("")}${SEATS.map((seat) => cellButton(f, { kind: "picks", seat, game: i })).join("")}</div></div>`;
    })
    .join("");
}

function nextSlot(slots: Slots): number {
  return slots.indexOf(null);
}

function taken(f: Form): Set<string> {
  return new Set(f.played.flatMap((g) => SEATS.flatMap((seat) => g.picks[seat].filter((n) => n !== null))));
}

function chosen(f: Form): string[] {
  const { cell } = f;
  return cell.kind === "pool" ? f.pools[cell.seat][cell.role] : f.played[cell.game].picks[cell.seat].filter((n) => n !== null);
}

function add(f: Form, name: string): string | null {
  const { cell } = f;
  if (chosen(f).includes(name)) return null;
  if (cell.kind === "pool") {
    f.pools[cell.seat][cell.role].push(name);
    remember(f);
    return null;
  }
  const slots = f.played[cell.game].picks[cell.seat];
  if (taken(f).has(name)) return `${name} is already picked in an earlier game`;
  const free = nextSlot(slots);
  if (free < 0) return "All five picks are in";
  slots[free] = name;
  remember(f);
  return null;
}

function toggle(f: Form, name: string): string | null {
  const { cell } = f;
  if (!chosen(f).includes(name)) return add(f, name);
  if (cell.kind === "pool") f.pools[cell.seat][cell.role] = f.pools[cell.seat][cell.role].filter((n) => n !== name);
  else {
    const slots = f.played[cell.game].picks[cell.seat];
    slots[slots.indexOf(name)] = null;
  }
  remember(f);
  return null;
}

function addList(f: Form, text: string): string | null {
  const { names, unknown } = readNames(LEAGUE, text);
  const refused = names.map((name) => add(f, name)).find((said) => said !== null);
  if (unknown.length) return `Couldn’t find ${unknown.join(", ")}`;
  return refused ?? null;
}

function pickerGrid(f: Form, query: string): string {
  const picked = new Set(chosen(f));
  const used = f.cell.kind === "picks" ? taken(f) : new Set<string>();
  const slots = f.cell.kind === "picks" ? f.played[f.cell.game].picks[f.cell.seat] : null;
  const free = slots ? nextSlot(slots) : -1;
  const role = f.cell.kind === "pool" ? f.cell.role : (ROLES[free] ?? null);
  const found = query.trim() ? matches(LEAGUE, query).map((m) => m.champion) : LEAGUE.champions.filter((c) => role === null ? picked.has(c.name) : c.role === role || c.flex.includes(role) || picked.has(c.name));
  if (!found.length) return `<p class="none">No champion matches “${esc(query.trim())}”.</p>`;
  return `<ol class="grid">${found
    .map((c, i) => {
      const on = picked.has(c.name);
      return `<li><button type="button" class="tile${on ? " chosen" : ""}${query.trim() && i === 0 ? " match" : ""}" data-add="${esc(c.name)}" aria-pressed="${on}"${!on && used.has(c.name) ? " disabled" : ""}>${face(c.name, 40)}<b class="nm">${esc(c.name)}</b></button></li>`;
    })
    .join("")}</ol>`;
}

const search = () => $<HTMLInputElement>(".setup-pick input");

function renderPicker(f: Form, said: string | null = null) {
  const { cell } = f;
  const team = teamName(f, cell.seat);
  const free = cell.kind === "picks" ? nextSlot(f.played[cell.game].picks[cell.seat]) : -1;
  $(".setup-pick h3").textContent = cell.kind === "pool" ? `${team} · ${ROLE_LABEL[cell.role]} pool` : `${team} · Game ${cell.game + 1} picks`;
  $(".setup-pick .hint").textContent = said ?? (cell.kind === "pool" ? "Tap champions, or paste a list." : free < 0 ? "All five picks are in." : `${ROLE_LABEL[ROLES[free]]} next. Or paste five, top to support.`);
  $(".setup-pick .hint").classList.toggle("warn", said !== null);
  $(".setup-grid").innerHTML = pickerGrid(f, search().value);
}

function render(f: Form, said: string | null = null) {
  $(".matrix.pools").innerHTML = poolRows(f);
  if (!f.editing) {
    $(".played-list").innerHTML = playedRows(f);
    const game = f.played.length + 1;
    $<HTMLElement>("[data-legend=side]").textContent = `Your side in Game ${game}`;
    $<HTMLElement>("[data-legend=first]").textContent = `First pick in Game ${game}`;
    $("[data-testid=start-series]").textContent = `Start Game ${game}`;
  }
  fail("");
  renderPicker(f, said);
}

function fail(message: string) {
  $(".setup-error").textContent = message;
}

function teams(f: Form): OwnTeams {
  return { nameA: f.names.A, nameB: f.names.B, pools: { teamA: f.pools.A, teamB: f.pools.B } };
}

function submit(f: Form, actions: DeskActions) {
  try {
    if (f.editing) actions.editTeams(teams(f));
    else {
      actions.startSeries(createOwnSeries({
        ...teams(f),
        firstSide: f.side,
        firstPick: f.firstPick,
        earlier: f.played.map((g) => {
          const mine = g.picks.A.filter((n) => n !== null);
          const other = g.picks.B.filter((n) => n !== null);
          return { side: g.side, winner: (g.won === "A") === (g.side === "blue") ? "blue" : "red", picksA: mine, picksB: other };
        }),
      }));
    }
    if (!f.editing) newDraft = null;
    edits = null;
    dialog().close();
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    fail(error.message);
  }
}

function frame(f: Form): string {
  const name = (seat: Seat) => `<label class="field"><span>${PLACEHOLDER[seat]}</span><input type="text" name="name${seat}" value="${esc(f.names[seat])}" maxlength="32" placeholder="${seat === "A" ? "Team name" : "Opponent name"}" autocomplete="off" spellcheck="false"></label>`;
  const counts = Array.from({ length: MOST_PLAYED + 1 }, (_, n) => ({ value: String(n), text: n === 0 ? "None" : String(n) }));
  return `<form method="dialog" data-testid="setup" novalidate>
    <header><h2>${f.editing ? "Teams and pools" : "Start your draft"}</h2><button type="button" class="icon-btn" data-action="close-setup" aria-label="Close">${ICON.close}</button></header>
    <div class="setup-body">
      <div class="setup-main">
        <div class="pair">${name("A")}${name("B")}</div>
        ${f.editing ? "" : `<div class="pair">${sideChoice("side", `<span data-legend="side"></span>`, f.side)}${sideChoice("first", `<span data-legend="first"></span>`, f.firstPick)}</div>
        <section><h3>Games already played</h3>${choice("count", "How many", counts, String(f.played.length))}<div class="played-list"></div></section>`}
        <section><h3>Comfort pools <small>Optional</small></h3><p class="lead">${COMFORT_MEANING}</p><div class="matrix pools"></div></section>
      </div>
      <section class="setup-pick" aria-label="Choose champions">
        <header><h3></h3><button type="button" class="btn small" data-action="done-picking">Done</button></header>
        <label class="search">${ICON.search}<input type="search" placeholder="Search or paste a list" aria-label="Search or paste champions" autocomplete="off" spellcheck="false" enterkeyhint="go"></label>
        <p class="hint" aria-live="polite"></p>
        <div class="setup-grid"></div>
      </section>
    </div>
    <footer><p class="setup-error" role="alert"></p><button type="submit" class="btn primary" data-testid="start-series">${f.editing ? "Save" : "Start Game 1"}</button></footer>
  </form>`;
}

export function openSetup(view: DeskView, editing: boolean) {
  const { series } = view;
  const own = editing || !isShowcase(series) ? series.pools : undefined;
  const saved = editing ? edits : newDraft;
  form = saved && saved.source === series.pools ? saved : {
    editing,
    source: series.pools,
    names: { A: own ? (series.nameA ?? "") : "", B: own ? (series.nameB ?? "") : "" },
    pools: { A: copyPools(own?.teamA ?? EMPTY_POOLS), B: copyPools(own?.teamB ?? EMPTY_POOLS) },
    side: "blue",
    firstPick: "blue",
    played: [],
    cell: { kind: "pool", seat: "A", role: "TOP" },
  };
  dialog().dataset.editing = String(editing);
  dialog().innerHTML = frame(form);
  showPicker(false);
  render(form);
  dialog().showModal();
  if (window.matchMedia(WIDE).matches) $<HTMLInputElement>("input[name=nameA]", dialog()).focus();
}

function showPicker(on: boolean) {
  dialog().classList.toggle("picking", on);
  $<HTMLElement>(".setup-main").inert = on && !window.matchMedia(WIDE).matches;
}

function onChange(f: Form, input: HTMLInputElement) {
  remember(f);
  const [field, at] = input.name.split(".");
  const side: Side = input.value === "red" ? "red" : "blue";
  if (field === "side" && at === undefined) f.side = side;
  if (field === "side" && at !== undefined) f.played[Number(at)].side = side;
  if (field === "first") f.firstPick = side;
  if (field === "won") f.played[Number(at)].won = input.value === "B" ? "B" : "A";
  if (field !== "count") return;
  const count = Number(input.value);
  f.played = Array.from({ length: count }, (_, i) => f.played[i] ?? { side: "blue", won: i % 2 ? "B" : "A", picks: { A: emptySlots(), B: emptySlots() } });
  if (f.cell.kind === "picks" && f.cell.game >= count) f.cell = { kind: "pool", seat: "A", role: "TOP" };
  render(f);
}

export function mountSetup(actions: DeskActions) {
  $("#app").insertAdjacentHTML("beforeend", `<dialog class="setup" aria-label="Your draft"></dialog>`);
  const sheet = dialog();
  const wide = window.matchMedia(WIDE);
  wide.addEventListener("change", () => {
    if (form) showPicker(sheet.classList.contains("picking"));
  });
  sheet.addEventListener("close", () => {
    if (sheet.open) return;
    form = null;
    sheet.innerHTML = "";
  });
  sheet.addEventListener("submit", (ev) => {
    ev.preventDefault();
    if (form) submit(form, actions);
  });
  sheet.addEventListener("change", (ev) => {
    const input = ev.target;
    if (form && input instanceof HTMLInputElement && input.type === "radio") onChange(form, input);
  });
  sheet.addEventListener("input", (ev) => {
    const input = ev.target;
    if (!form || !(input instanceof HTMLInputElement)) return;
    if (input === search()) return renderPicker(form);
    if (input.name !== "nameA" && input.name !== "nameB") return;
    const seat: Seat = input.name === "nameA" ? "A" : "B";
    form.names[seat] = input.value;
    remember(form);
    for (const el of $$<HTMLElement>(`[data-name="${seat}"]`, sheet)) el.textContent = teamName(form, seat);
    renderPicker(form);
  });
  sheet.addEventListener("paste", (ev) => {
    const text = ev.clipboardData?.getData("text") ?? "";
    if (!form || ev.target !== search() || !/[,;\n\t]/.test(text)) return;
    ev.preventDefault();
    render(form, addList(form, text));
  });
  sheet.addEventListener("keydown", (ev) => {
    if (!form || ev.target !== search() || ev.key !== "Enter" || ev.isComposing) return;
    ev.preventDefault();
    const text = search().value;
    const [first] = matches(LEAGUE, text);
    if (!text.trim() || (!text.includes(",") && !first)) return;
    search().value = "";
    render(form, text.includes(",") ? addList(form, text) : add(form, first.champion.name));
  });
  sheet.addEventListener("click", (ev) => {
    const el = ev.target as HTMLElement;
    if (!form) return;
    const cell = el.closest<HTMLElement>("[data-cell]")?.dataset.cell;
    if (cell) {
      form.cell = readCell(cell);
      search().value = "";
      render(form);
      $<HTMLElement>(".setup-grid").scrollTop = 0;
      showPicker(true);
      $<HTMLElement>(wide.matches ? ".setup-pick input" : "[data-action=done-picking]").focus();
      return;
    }
    const add = el.closest<HTMLButtonElement>("[data-add]");
    if (add && !add.disabled) {
      const said = toggle(form, add.dataset.add!);
      search().value = "";
      render(form, said);
      return;
    }
    const action = el.closest<HTMLElement>("[data-action]")?.dataset.action;
    if (action === "done-picking") {
      showPicker(false);
      $<HTMLElement>(`[data-cell="${cellKey(form.cell)}"]`).focus();
    }
    if (action === "close-setup" || el === sheet) sheet.close();
  });
}
