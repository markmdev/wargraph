import "./style.css";
import "./decision.css";
import "./sheet.css";
import "./evidence.css";
import "./dossier.css";
import { ROLES, ROLE_LABEL, champ, type Role } from "./champions.ts";
import { FLOOR } from "./cohort.ts";
import { buildDossier, columnTitle, dragonLabels, SOURCE_LABEL } from "./dossier.ts";
import { other, picksOf, type Action } from "./fearless.ts";
import { THEM, US } from "./history.ts";
import { followLink, linkTo, parseLink, type Link } from "./link.ts";
import { goldText } from "./macro.ts";
import { compete, lineText, MAX_CHANGES, type Judged } from "./planners.ts";
import { futureGames, PATCH, SCENARIOS, sideTeam, type Branch } from "./scenario.ts";
import { goldChart, goldSpan, schematic } from "./schematic.ts";
import { carryBanner, lockableIn, resolveScenario } from "./series.ts";
import { guardStore, isLocked, isPristine, lockCurrent, resetSession, restoreSession, saveSession, selectBranch, selectedBranch, switchScenario as enterScenario, type StorageFailure } from "./session.ts";
import { roleGlyphPath } from "./svg.ts";
import { alternativeTo, bandOf, buildWorld, comfortLeft, COMFORT_GAMES, costSentences, evaluateBranch, lineCost, nextGameLabel, openRoom, replyBand, type BranchEval, type CostSide, type LineCost, type PoolColumn, type Room } from "./warroom.ts";

interface ProbeState {
  scenario: string;
  locks: number;
  branch: string;
  supported: boolean;
  response: string[];
  pools: string;
  macro: string | null;
  gold: string | null;
  stamp: boolean;
  lockDisabled: boolean;
  locked: boolean;
  lockedBranch: string | null;
  planners: { id: string; status: string; line: string; call: string | null }[];
  callChange: string;
  prepLine: string;
  coachLine: string;
  banChip: boolean;
  banReturnsNext: boolean;
  g5Guaranteed: boolean;
  sourceBadge: string;
  refusals: string[];
  carry: string | null;
  vaultG3: string[];
  consequence: string;
  lockWhy: string | null;
  alternative: string;
  cost: Record<string, string[]>;
  cardRefusals: Record<string, string[]>;
  saved: boolean;
  shared: boolean;
  notice: string | null;
  whyOpen: boolean;
  whySection: string | null;
  hash: string;
}

interface Probe {
  ready: number;
  feedback: number[];
  settle: number[];
  preview: number[];
  export: number[];
  state(): ProbeState;
}

declare global {
  interface Window {
    __wargraph: Probe;
  }
}

const REVEAL_MS = [110, 170, 230];
const SECTIONS = [
  ["draft", "Draft board"],
  ["answer", "Their answer"],
  ["vault", "Fearless vault"],
  ["macro", "Macro evidence"],
  ["pools", "Legal pools"],
  ["strategists", "Strategists"],
] as const;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const $ = <T extends Element>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const $$ = <T extends Element>(sel: string, root: ParentNode = document) => Array.from(root.querySelectorAll<T>(sel));

const glyph = (role: Role, size = 12, cls = "") => {
  const r = size / 2;
  return `<svg class="glyph g-${role.toLowerCase()} ${cls}" width="${size}" height="${size}" viewBox="${-r - 1} ${-r - 1} ${size + 2} ${size + 2}" aria-hidden="true"><path d="${roleGlyphPath(role, r)}"/></svg>`;
};

const UNSAVED: Record<StorageFailure, string> = {
  full: "Not saved · this tab's storage is full",
  blocked: "Not saved · tab storage is blocked",
};

const world = buildWorld();
const lockable = lockableIn(world, SCENARIOS);
const store = guardStore(() => window.sessionStorage);
const own = restoreSession(SCENARIOS, store, lockable);
let session = own;
const shared = () => session !== own;
const persist = () => {
  if (!shared()) saveSession(own, store);
};
const rooms = new Map<string, Room>();
const roomFor = (id: string) => {
  const before = SCENARIOS[SCENARIOS.findIndex((s) => s.id === id) - 1];
  const key = `${id}@${(before && session.locked.get(before.id)) ?? "preview"}`;
  if (!rooms.has(key)) rooms.set(key, openRoom(world, resolveScenario(world, SCENARIOS, session, id)));
  return rooms.get(key)!;
};
const evals = new WeakMap<Room, Map<string, BranchEval>>();
const evalOf = (room: Room, b: Branch) => {
  if (!evals.has(room)) evals.set(room, new Map());
  const byBranch = evals.get(room)!;
  if (!byBranch.has(b.id)) byBranch.set(b.id, evaluateBranch(room, b));
  return byBranch.get(b.id)!;
};

const LINK_REFUSED = "That link does not match this series · showing your own draft.";

function applyLink(link: Link): string | null {
  if (link.game !== null) {
    const target = followLink(link, own, SCENARIOS, lockable);
    if (!target) return LINK_REFUSED;
    session = target.session;
  } else if (link.line !== null) {
    if (!session.branches.get(session.scenario)!.includes(link.line)) return LINK_REFUSED;
    selectBranch(session, link.line);
  }
  persist();
  return null;
}

const opening = parseLink(window.location.hash);
const openingRefused = applyLink(opening);

function viewOf() {
  const room = roomFor(session.scenario);
  const branch = room.scenario.branches.find((b) => b.id === selectedBranch(session))!;
  const current = evalOf(room, branch);
  return { room, branch, current, judged: compete(room, current.projection.line), previous: null as BranchEval | null };
}

const state = {
  ...viewOf(),
  token: 0,
  feedbackPending: false,
  notice: (openingRefused ? { text: openingRefused, go: null } : null) as { text: string; go: string | null } | null,
};

function syncState() {
  Object.assign(state, viewOf());
}

const scenario = () => state.room.scenario;
const short = (team: string) => (team === US ? "CV" : "HF");
const lockedId = () => session.locked.get(scenario().id) ?? null;
const allEvals = () => scenario().branches.map((b) => evalOf(state.room, b));
const currentCost = (): LineCost => lineCost(state.room, state.current, alternativeTo(allEvals(), state.current, lockedId()));

const probe: Probe = { ready: 0, feedback: [], settle: [], preview: [], export: [], state: () => probeState() };
window.__wargraph = probe;

const afterPaint = (fn: (t: number) => void) => requestAnimationFrame(() => fn(performance.now()));

function shell() {
  const tabs = SCENARIOS.map((s) => `<button type="button" role="radio" class="scn" data-scenario="${s.id}" aria-label="${esc(s.tab)}"><span class="long">${esc(s.tab)}</span><span class="short">${esc(s.tabShort)}</span></button>`).join("");
  const nav = SECTIONS.map(([id, label]) => `<a href="#why=${id}" data-section="${id}">${label}</a>`).join("");
  $("#app").innerHTML = `
  <header class="topbar">
    <a class="brand" href="/" aria-label="WARGRAPH home"><svg viewBox="0 0 24 24" class="brand-mark" aria-hidden="true"><path d="M4 18 L9 8 L14 14 L20 5"/><circle cx="4" cy="18" r="1.6"/><circle cx="9" cy="8" r="1.6"/><circle cx="14" cy="14" r="1.6"/><circle cx="20" cy="5" r="1.6"/></svg><span class="brand-word">WARGRAPH</span></a>
    <nav class="crumbs" aria-label="Context"><span class="crumb-teams">${US} vs ${THEM}</span><i></i><span class="crumb-format">Bo5 · Full Fearless</span></nav>
    <div class="scenarios" role="radiogroup" aria-label="Simulated series scenario">${tabs}</div>
    <nav class="toplinks" aria-label="Evidence">
      <a href="/results" aria-label="Backtest and method"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20 V13 M10 20 V8 M16 20 V11 M22 20 V4"/></svg><span>Backtest</span></a>
      <a href="/verified" aria-label="Judge receipts sign-in"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11 V7 a4 4 0 0 1 8 0 V11"/></svg><span>Judges</span></a>
    </nav>
    <div class="source-badge" data-testid="source-badge" title="Invented teams, champions and games. No match data.">${SOURCE_LABEL}</div>
  </header>
  <main class="stage">
    <div class="head">
      <div class="head-text">
        <p class="eyebrow"><span class="us-dot"></span><span class="long seat"></span><span class="short seat-short"></span><span class="dim selection"></span></p>
        <h1 data-testid="hero-title"></h1>
        <p class="carry" data-testid="carry" hidden></p>
      </div>
      <div class="head-side">
        <ol class="ladder" aria-label="Series path"></ol>
        <p class="saved" data-testid="saved" hidden><span></span><button type="button" data-testid="reset-session">Reset</button><button type="button" data-testid="leave-shared" hidden>My draft</button></p>
      </div>
    </div>
    <section class="rail" data-testid="rail" aria-label="Draft line"></section>
    <div class="lower">
      <section class="cost" data-testid="cost" aria-label="What this line costs"></section>
      <section class="actions" aria-label="Decision">
        <div class="yours"></div>
        <p class="consequence" data-testid="consequence"></p>
        <div class="buttons">
          <button type="button" class="btn primary" data-testid="lock-line">Lock this line</button>
          <button type="button" class="btn ghost" data-testid="prep-line">Prep dossier</button>
        </div>
        <p class="lock-why" data-testid="lock-why" hidden></p>
        <p class="unsaved" data-testid="unsaved" role="status" hidden></p>
        <p class="notice" data-testid="notice" role="status" hidden></p>
        <button type="button" class="why-open" data-testid="why-open" aria-haspopup="dialog"><b>Why this line?</b><small></small><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5 L16 12 L9 19"/></svg></button>
      </section>
    </div>
  </main>
  <dialog class="why" data-testid="why" aria-label="Why this line">
    <header class="why-bar">
      <div class="why-title"><b>Why this line?</b><span class="why-line"></span></div>
      <div class="why-switch" role="radiogroup" aria-label="Line shown"></div>
      <button type="button" class="why-close" data-action="close-why">Close</button>
    </header>
    <nav class="why-nav" aria-label="Evidence sections">${nav}</nav>
    <div class="why-body">
      <section class="draft" data-section="draft" data-testid="draft" aria-label="Current draft"></section>
      <section class="answer" data-section="answer" data-testid="answer" aria-label="Opponent answer"></section>
      <section class="vault" data-section="vault" data-testid="vault" aria-label="Fearless vault"></section>
      <section class="macro" data-section="macro" data-testid="macro" aria-label="Macro pressure"></section>
      <section class="pools" data-section="pools" data-testid="pools" aria-label="Remaining legal pools"></section>
      <section class="strategists" data-section="strategists" data-testid="strategists" aria-label="Draft strategists">
        <div class="sec-head"><h2>Draft strategists</h2><span class="sub">Same legal tree · ≤${MAX_CHANGES} changes · referee decides</span></div>
        <div class="callbox" data-change=""></div>
        <div class="agent-list" data-settled="false"></div>
      </section>
    </div>
  </dialog>
  <dialog class="dossier" aria-label="Series prep dossier">
    <div class="dossier-bar">
      <span>Series prep dossier</span>
      <div><button type="button" data-action="print">Print</button><button type="button" data-action="download">Download</button><button type="button" data-action="close">Close</button></div>
    </div>
    <div class="dossier-body"></div>
  </dialog>`;
}

function renderHead() {
  const s = scenario();
  $(".seat").textContent = s.seat;
  $(".seat-short").textContent = s.seatShort;
  $(".selection").textContent = `· ${s.selection}`;
  $("[data-testid=hero-title]").textContent = s.title;
  const before = SCENARIOS[SCENARIOS.findIndex((x) => x.id === s.id) - 1];
  const from = !before ? "not your draft" : s.basis ? `built on Game ${before.game.number} · ${s.basis}, not your draft` : `default Game ${s.game.number} preview, not your draft`;
  const carry = shared() ? `Shared link · ${from}` : carryBanner(s, SCENARIOS);
  const banner = $<HTMLElement>("[data-testid=carry]");
  banner.hidden = !carry;
  banner.textContent = carry ?? "";
  banner.classList.toggle("on", Boolean(s.basis) && !shared());
  banner.classList.toggle("shared", shared());
  $$<HTMLButtonElement>(".scn").forEach((b) => {
    const on = b.dataset.scenario === s.id;
    b.setAttribute("aria-checked", String(on));
    b.tabIndex = on ? 0 : -1;
    b.classList.toggle("on", on);
  });
}

function renderSaved() {
  const status = $<HTMLElement>("[data-testid=saved]");
  const unsaved = !shared() && !isPristine(own) && store.failure ? UNSAVED[store.failure] : null;
  status.hidden = !shared() && isPristine(own);
  status.classList.toggle("warn", unsaved !== null);
  $("span", status).textContent = shared() ? "Viewing a shared link" : (unsaved ?? "Draft saved in this tab");
  $<HTMLElement>("[data-testid=reset-session]").hidden = shared();
  $<HTMLElement>("[data-testid=leave-shared]").hidden = !shared();
  const line = $<HTMLElement>("[data-testid=unsaved]");
  line.hidden = unsaved === null;
  line.textContent = unsaved === null ? "" : `${unsaved} · it lasts until you reload`;
}

function renderVault() {
  const s = scenario();
  const rows = s.prior.map((g) => {
    const teamOf = (a: Action) => ((a.side === "blue" ? g.blueTeam : g.redTeam) === US ? "us" : "them");
    const picks = picksOf(g.actions);
    const ordered = [...picks.filter((a) => teamOf(a) === "us"), ...picks.filter((a) => teamOf(a) === "them")];
    const won = (g.winner === "blue" ? g.blueTeam : g.redTeam) === US ? "CV won" : "HF won";
    return `<div class="vault-row"><span class="vault-g">G${g.number}<small>${won}</small></span><ul>${ordered
      .map((a) => {
        const c = champ(a.champion);
        return `<li class="lock ${teamOf(a)}" data-champ="${esc(a.champion)}" title="${esc(a.champion)} · ${ROLE_LABEL[a.role ?? c.role]}">${glyph(a.role ?? c.role, 11)}<span class="nm">${esc(a.champion)}</span></li>`;
      })
      .join("")}</ul></div>`;
  }).join("");
  $(".vault").innerHTML = `<div class="sec-head"><h2>Fearless vault</h2><span class="sub"><b>${state.room.locks.size}</b> picks locked for both teams in Games ${s.game.number}–5 · bans never carry</span></div>${rows}`;
}

function renderLadder() {
  const s = scenario();
  const done = s.prior.map((g) => {
    const winner = g.winner === "blue" ? g.blueTeam : g.redTeam;
    return `<li class="done ${winner === US ? "us" : "them"}"><b>G${g.number}</b><span>${short(winner)}</span></li>`;
  });
  const live = `<li class="live"><b>G${s.game.number}</b><span>Live</span></li>`;
  const next = futureGames(s).map((g) =>
    g.conditional
      ? `<li class="maybe" data-conditional="true" title="Game ${g.number} only if the series is 2–2"><b>G${g.number}</b><span>Only if 2–2</span></li>`
      : `<li class="next"><b>G${g.number}</b><span>Next</span></li>`,
  );
  $(".ladder").innerHTML = [...done, live, ...next].join("");
}

function banNote(): { text: string; conditional: boolean } {
  const s = scenario();
  const next = futureGames(s)[0];
  if (!next) return { text: `Game ${s.game.number} ban`, conditional: false };
  return next.conditional ? { text: `Game ${s.game.number} ban · back if Game ${next.number} happens`, conditional: true } : { text: `Game ${s.game.number} ban · returns in Game ${next.number}`, conditional: false };
}

function draftSide(e: BranchEval, side: "blue" | "red") {
  const s = scenario();
  const acts = e.projection.actions;
  const team = sideTeam(s, side);
  const known = s.game.actions.length;
  const lineNames = new Set(e.projection.line.map(([n]) => n));
  const nowNames = new Set(e.projection.line.slice(0, 2).map(([n]) => n));
  const note = banNote();
  const bans = acts.map((a, i) => ({ a, i })).filter(({ a }) => a.kind === "ban" && a.side === side);
  const picks = acts.map((a, i) => ({ a, i })).filter(({ a }) => a.kind === "pick" && a.side === side);
  const banHtml = bans
    .map(({ a, i }) => {
      const current = a.champion === s.ban;
      const projected = i >= known;
      return `<li class="ban ${projected ? "proj" : ""} ${current ? "ban-back" : ""}" ${current ? `data-testid="ban-chip"${note.conditional ? ' data-conditional="true"' : ""}` : ""}>${glyph(champ(a.champion).role, 10)}<span>${esc(a.champion)}</span>${current ? `<em>${esc(note.text)}</em>` : ""}</li>`;
    })
    .join("");
  const pickHtml = picks
    .map(({ a, i }) => {
      const mine = side === s.game.us;
      const status = i < known ? "Locked in" : mine && lineNames.has(a.champion) ? (nowNames.has(a.champion) ? "Line · now" : "Line · later") : "Projected";
      const cls = i < known ? "in" : mine ? "line" : "proj";
      return `<li class="pick ${cls}">${glyph(a.role!, 13)}<span class="nm">${esc(a.champion)}</span><span class="st">${status}</span></li>`;
    })
    .join("");
  return `<div class="side ${side} ${team === US ? "us" : "them"}">
    <div class="side-head"><span class="side-tag">${side === "blue" ? "Blue" : "Red"}</span><b>${esc(team)}</b>${side === s.game.firstPick ? '<span class="fp">1st pick</span>' : ""}</div>
    <ul class="bans">${banHtml}</ul>
    <ol class="picks">${pickHtml}</ol>
  </div>`;
}

function renderDraft(e: BranchEval) {
  const s = scenario();
  $(".draft").innerHTML = `<div class="sec-head"><h2>Game ${s.game.number} draft</h2><span class="sub">${s.game.actions.length} of 20 steps locked · rest projected · Patch ${PATCH}</span></div>
    <div class="sides">${draftSide(e, "blue")}${draftSide(e, "red")}</div>`;
}

function answerSeat(): string {
  const s = scenario();
  const theirSide = other(s.game.us);
  return `${theirSide} pick ${picksOf(s.game.actions, theirSide).length + 1}`;
}

function renderAnswer(e: BranchEval) {
  const rows = e.projection.response
    .map((c, i) => `<li data-champ="${esc(c.champion)}"><span class="rk">${i + 1}</span>${glyph(c.role, 13)}<span class="nm">${esc(c.champion)}</span><span class="rl">${ROLE_LABEL[c.role]}</span><span class="bar"><i style="width:${Math.min(100, c.p * 300)}%"></i></span><span class="pb">${replyBand(c)}</span></li>`)
    .join("");
  $(".answer").innerHTML = `<div class="sec-head"><h2>${THEM} answer</h2><span class="sub">Synthetic policy · ${answerSeat()}</span></div>
    <ol class="resp">${rows}</ol>
    <p class="foot">Fit on earlier games only · legal champions only · team pool with league backoff</p>`;
}

function nextShort(column: PoolColumn | undefined): string {
  if (!column) return "";
  return column.conditional ? `G${column.game} if 2–2` : `Game ${column.game}`;
}

function renderRail() {
  const s = scenario();
  const locked = lockedId();
  const cards = s.branches
    .map((b) => {
      const ev = evalOf(state.room, b);
      const sel = b.id === state.branch.id;
      const isLock = locked === b.id;
      const next = ev.pools.find((c) => !c.current);
      const line = ev.projection.line;
      const pick = ([n, r]: [string, Role]) => `<span class="pk">${glyph(r, 11)}${esc(n)}</span>`;
      const dragon = ev.supported && ev.macro.bands ? bandOf(ev.macro.bands[s.game.us]) : null;
      const status = isLock ? "Locked ✓" : ev.supported ? "Supported" : "Needs a scrim";
      const facts = !ev.supported ? "" : `<span class="stop-facts">
          <span class="fact"><i>${short(THEM)} answers</i><b>${esc(ev.projection.response[0]?.champion ?? "—")}</b></span>
          ${next ? `<span class="fact"${next.conditional ? ' data-conditional="true"' : ""}><i>${nextShort(next)} comfort left</i><b><span class="t-us">CV ${comfortLeft(next, "us").length}</span><span class="t-them">HF ${comfortLeft(next, "them").length}</span></b></span>` : ""}
          <span class="fact"><i>CV first dragon</i><b>${dragon}</b></span>
        </span>`;
      const refusal = ev.supported ? "" : `<span class="stop-refusal" data-testid="card-refusal">${ev.refusals.map((r) => `<span>${esc(r)}</span>`).join("")}</span>`;
      return `<button type="button" role="radio" class="stop ${ev.supported ? "ok" : "off"} ${sel ? "sel" : ""} ${isLock ? "locked" : ""}" aria-checked="${sel}" data-branch="${b.id}" tabindex="${sel ? 0 : -1}">
        <span class="stop-top"><span class="stop-l">${b.letter}</span><b class="stop-name">${esc(b.name)}</b><span class="stop-status">${status}</span></span>
        <span class="stop-picks">${line.slice(0, 2).map(pick).join("")}<em>now</em><span class="later">${line.slice(2).map(pick).join("")}<em>later</em></span></span>
        ${facts}${refusal}
      </button>`;
    })
    .join("");
  $(".rail").innerHTML = `<div class="track" role="radiogroup" aria-label="Game ${s.game.number} line">${cards}</div>`;
}

function renderCost() {
  const s = scenario();
  const cost = currentCost();
  const sides: [CostSide, string][] = [[cost.selected, "sel"], [cost.alternative, "alt"]];
  const head = ([c, cls]: [CostSide, string]) => `<th scope="col" class="${cls} ${c.eval.supported ? "" : "off"}"><b>${c.eval.branch.letter}</b><span>${esc(c.eval.branch.name)}</span></th>`;
  const row = (key: string, label: string, hint: string, cell: (c: CostSide) => string, conditional = false) =>
    `<tr data-row="${key}"${conditional ? ' data-conditional="true"' : ""}><th scope="row">${label}<small>${hint}</small></th>${sides.map(([c, cls]) => `<td class="${cls}">${cell(c)}</td>`).join("")}</tr>`;
  const names = (verb: string, xs: string[]) => (xs.length ? `<small>${verb} ${xs.map(esc).join(", ")}</small>` : `<small>${verb} nothing extra</small>`);
  const next = nextGameLabel(cost);
  const poolRows =
    cost.game === null
      ? ""
      : row("us", `${next} · CV`, "comfort picks left", (c) => `<b class="num t-us">${c.usLeft.length}</b>${names("spends", c.usSpent)}`, cost.conditional) +
        row("them", `${next} · HF`, "comfort picks left", (c) => `<b class="num t-them">${c.themLeft.length}</b>${names("loses", c.themLost)}`, cost.conditional);
  const dragon = (c: CostSide) => (c.dragon ? `<b class="num">${bandOf(c.dragon)}</b><small>in similar simulated drafts</small>` : `<span class="stamp small">Needs a scrim</span><small>estimate withheld · off support</small>`);
  const against = cost.alternative.eval.branch.id === lockedId() ? "against your locked line" : "against the supported alternative";
  $<HTMLElement>(".cost").dataset.alternative = cost.alternative.eval.branch.id;
  $(".cost").innerHTML = `<div class="sec-head"><h2>What ${cost.selected.eval.branch.letter} costs</h2><span class="sub">${against} · ${cost.alternative.eval.branch.letter}</span></div>
    <table><thead><tr><th scope="col"><span class="sr">Measure</span></th>${sides.map(head).join("")}</tr></thead><tbody>
      ${row("reply", `${short(THEM)} answers`, answerSeat(), (c) => `<span class="reply">${c.reply.map((r) => `<span class="rp">${glyph(r.role, 11)}${esc(r.champion)}<i>${replyBand(r)}</i></span>`).join("")}</span>`)}
      ${poolRows}
      ${row("dragon", "CV first dragon", `Game ${s.game.number} · by 14:00`, dragon)}
    </tbody></table>
    <p class="cost-note">Comfort pick = ${COMFORT_GAMES}+ games in its role · bands are descriptive, not a causal effect</p>`;
}

function poolCell(cell: { us: string[]; them: string[] }, prev: { us: string[]; them: string[] } | null, role: Role, game: number, back: string | null) {
  const changed = prev && (prev.us.length !== cell.us.length || prev.them.length !== cell.them.length);
  const bar = (n: number, cls: string) => `<span class="pbar ${cls}">${Array.from({ length: 5 }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("")}<b>${n}</b></span>`;
  return `<td class="${changed ? "changed" : ""}" data-role="${role}" data-game="g${game}" data-us="${esc(cell.us.join(","))}" data-them="${esc(cell.them.join(","))}">
    ${bar(cell.us.length, "us")}${bar(cell.them.length, "them")}${back ? `<em class="returns">${esc(back)} back</em>` : ""}</td>`;
}

function renderPools(e: BranchEval) {
  const s = scenario();
  const cols: PoolColumn[] = e.pools;
  const prev = state.previous?.pools.length === cols.length ? state.previous.pools : null;
  const [now, next] = cols;
  const rows = ROLES.map((r) => {
    const back = next && next.cells[r].us.includes(s.ban) && !now.cells[r].us.includes(s.ban) ? s.ban : null;
    const cells = cols.map((c, i) => poolCell(c.cells[r], c.current ? null : prev?.[i]?.cells[r] ?? null, r, c.game, i === 1 ? back : null)).join("");
    return `<tr><th scope="row">${glyph(r, 12)}<span>${ROLE_LABEL[r]}</span></th>${cells}</tr>`;
  }).join("");
  const head = cols
    .map((c) => {
      const long = c.current ? `Game ${c.game} · now` : c.conditional ? `Game ${c.game} · if it happens · ${world.g5.band}` : `Game ${c.game} · after this line`;
      const shortText = c.current ? `G${c.game} now` : c.conditional ? `G${c.game} if 2–2` : `G${c.game} next`;
      return `<th scope="col"${c.conditional ? ' data-conditional="true"' : ""}${c.current ? ' class="now"' : ""}><span class="long">${esc(long)}</span><span class="short">${esc(shortText)}</span></th>`;
    })
    .join("");
  $<HTMLElement>(".pools").dataset.cols = String(cols.length);
  $(".pools").innerHTML = `<div class="sec-head"><h2>Remaining legal pools</h2><span class="sub">Comfort picks (${COMFORT_GAMES}+ games) left after Fearless locks · <span class="k us">CV</span> <span class="k them">HF</span></span></div>
    <table><thead><tr><th scope="col"><span class="sr">Role</span></th>${head}</tr></thead><tbody>${rows}</tbody></table>`;
  $(".pools table").setAttribute("aria-label", cols.map(columnTitle).join(", "));
}

function renderMacro(e: BranchEval) {
  const s = scenario();
  const m = e.macro;
  const base = state.room.baseline;
  const labels = dragonLabels(s);
  const cls: Record<string, string> = { [s.game.us]: "us", [other(s.game.us)]: "them", neither: "nil" };
  const order = [other(s.game.us), s.game.us, "neither"] as const;
  const supported = e.supported && m.bands && m.gold;
  const bars = supported
    ? `<ul class="dbars" data-testid="macro-band">${order
        .map((k) => {
          const [lo, hi] = m.bands![k];
          const [blo] = base.bands![k];
          return `<li class="${cls[k]}"><span class="dl">${esc(labels[k].replace(/ \((blue|red)\)$/, (_, x) => ` · ${x}`))}</span><span class="dtrack"><i style="left:${lo}%;width:${hi - lo}%"></i><u style="left:${blo}%"></u></span><b>${lo}–${hi}%</b></li>`;
        })
        .join("")}</ul>
      <p class="cohort">Cohort · ${esc(m.label)} · <b>${m.nBand}</b> games · ${FLOOR.series}+ series · ${FLOOR.opponents}+ opponents · tick and dashed gold = all ${s.game.us}-side games · gold scale ±${(goldSpan(m.gold!, base.gold!) / 1000).toFixed(1)}k</p>
      <p class="caveat">Descriptive, simulated cohort, not a causal effect.</p>`
    : `<div class="refuse" data-testid="off-support-stamp"><span class="stamp">Needs a scrim · Off support</span><p class="scope">Macro band and gold curve withheld · opponent answer still shown</p><ul>${e.refusals.map((r) => `<li>${esc(r)}</li>`).join("")}</ul></div>`;
  const gold = supported ? goldChart(m.gold!, base.gold!) : `<div class="gold-off">No gold curve off support</div>`;
  const g14 = supported ? `<span class="g14" data-testid="gold-14">${goldText(m.gold!.median[14])}</span>` : "";
  $(".macro").innerHTML = `<div class="sec-head"><h2>Macro pressure</h2><span class="sub keep">First Dragon &amp; 14m Gold</span></div>
    <div class="macro-body ${supported ? "" : "is-off"}">
      <div class="macro-viz"><div class="schem-wrap">${schematic(m, supported ? m.rates : null, s.game.us)}</div>
      <div class="gold" data-testid="gold"><div class="gold-head"><span class="glabel">Earned gold · CV</span>${g14}</div>${gold}</div></div>
      <div class="macro-read">${bars}</div>
    </div>`;
}

function agentIcon(id: string) {
  if (id === "tempo") return `<svg viewBox="0 0 24 24" class="ai"><path d="M13 2 L5 14 H11 L10 22 L19 9 H13 Z"/></svg>`;
  if (id === "scaling") return `<svg viewBox="0 0 24 24" class="ai"><path d="M4 20 L4 14 M10 20 L10 10 M16 20 L16 6 M22 20 L22 3"/></svg>`;
  return `<svg viewBox="0 0 24 24" class="ai"><circle cx="12" cy="12" r="8"/><path d="M6 18 L18 6"/></svg>`;
}

function renderAgents(pending: boolean) {
  const s = scenario();
  const list = $<HTMLElement>(".agent-list");
  list.dataset.settled = String(!pending);
  list.innerHTML = state.judged
    .map((j, i) => {
      const status = j.status === "scored" ? "scored" : "refused";
      const chipHtml = j.call === "prep" ? `<span class="chip chip-call">Prep call</span>` : j.call === "tie" ? `<span class="chip tie">Tie</span>` : j.status === "scored" ? `<span class="chip">Scored</span>` : "";
      const right = j.status === "scored" ? `<div class="ag-score"><b>${j.band}</b><small>${s.game.us} first dragon</small></div>` : `<span class="stamp small">Needs a scrim</span>`;
      const why = j.status === "scored" ? `${esc(j.spec.objective)} · ${j.changes === 0 ? "keeps your line" : `${j.changes} change${j.changes > 1 ? "s" : ""} to your line`}` : `Off support · ${esc(j.reasons.length > 1 ? `CV has under ${COMFORT_GAMES} games on ${j.reasons.length} of these picks` : j.reasons[0])}`;
      return `<article class="agent ${status} ${j.call ?? ""} ${pending ? "pending" : ""}" data-agent="${j.spec.id}" style="--i:${i}">
        ${agentIcon(j.spec.id)}
        <div class="ag-main"><div class="ag-top"><b>${esc(j.spec.name)}</b>${chipHtml}<span class="nodes">${j.nodes} nodes</span></div>
          <div class="ag-line">${j.line.map(([n, r]) => `<span>${glyph(r, 11)}${esc(n)}</span>`).join("")}</div>
          <div class="ag-why">${why}</div></div>
        ${right}
      </article>`;
    })
    .join("");
}

function prepCall(): Judged | null {
  return state.judged.find((j) => j.call === "prep") ?? null;
}

function renderCallbox() {
  const call = $<HTMLElement>(".callbox");
  const prep = prepCall();
  const coach = lineText(state.current.projection.line);
  if (!prep) {
    call.dataset.change = "none";
    call.innerHTML = `<span class="chip warn">No scored line</span>`;
    return;
  }
  const changes = lineText(prep.line) !== coach;
  call.dataset.change = changes ? "changes" : "same";
  call.innerHTML = `<div class="call-top"><span class="chip ${changes ? "chip-call" : ""}">${changes ? "Prep call changes the line" : "Prep call keeps the line"}</span><span class="by">${esc(prep.spec.name)} · ${prep.band}</span></div>
    ${changes ? `<div class="from">${esc(coach)}</div>` : ""}<div class="to">${esc(lineText(prep.line))}</div>`;
}

function renderDecision() {
  const e = state.current;
  const cost = currentCost();
  const cons = $<HTMLElement>(".consequence");
  cons.innerHTML = costSentences(cost, short(US), short(THEM)).map((t) => `<span>${esc(t)}</span>`).join("");
  cons.dataset.conditional = String(cost.conditional);
  $(".yours").innerHTML = `<p class="yours-k">Your line<b>${e.branch.letter} · ${esc(e.branch.name)}</b></p>
    <p class="yours-line">${e.projection.line.map(([n, r]) => `<span>${glyph(r, 12)}${esc(n)}</span>`).join("")}</p>`;
  const why = $<HTMLElement>(".lock-why");
  why.hidden = e.supported && !shared();
  why.textContent = !e.supported ? `Can't lock ${e.branch.letter} · ${e.refusals[0] ?? "off support"}` : shared() ? "Shared link · open your own draft to lock a line" : "";
  const lock = $<HTMLButtonElement>("[data-testid=lock-line]");
  const locked = isLocked(session) && e.supported;
  lock.disabled = !e.supported || shared();
  lock.textContent = locked ? "Locked ✓" : "Lock this line";
  lock.classList.toggle("done", locked);
  const notice = $<HTMLElement>("[data-testid=notice]");
  notice.hidden = !state.notice;
  notice.innerHTML = state.notice ? `<span>${esc(state.notice.text)}</span>${state.notice.go ? `<button type="button" data-go="${state.notice.go}">Open ${esc(SCENARIOS.find((s) => s.id === state.notice!.go)!.tabShort)} →</button>` : ""}` : "";
  const prep = prepCall();
  const differs = prep && lineText(prep.line) !== lineText(e.projection.line);
  $(".why-open small").textContent = `Draft board · ${state.room.locks.size}-pick vault · evidence${differs ? " · a strategist disagrees" : ""}`;
}

function renderWhyBar() {
  const s = scenario();
  $(".why-line").textContent = `Game ${s.game.number} · ${state.branch.letter} · ${state.branch.name}`;
  $(".why-switch").innerHTML = s.branches
    .map((b) => `<button type="button" role="radio" aria-checked="${b.id === state.branch.id}" aria-label="Show line ${b.letter} · ${esc(b.name)}" data-branch="${b.id}" class="${b.id === state.branch.id ? "on" : ""}">${b.letter}</button>`)
    .join("");
  $$<HTMLAnchorElement>(".why-nav a").forEach((a) => a.setAttribute("href", linkTo(session, a.dataset.section!)));
}

function renderAll(pendingAgents: boolean) {
  const e = state.current;
  renderDraft(e);
  renderAnswer(e);
  renderMacro(e);
  renderPools(e);
  renderRail();
  renderCost();
  renderAgents(pendingAgents);
  renderCallbox();
  renderDecision();
  renderWhyBar();
  renderSaved();
  $(".stage").classList.toggle("enter", pendingAgents);
  document.documentElement.dataset.branch = e.branch.id;
  document.documentElement.dataset.scenario = scenario().id;
  if (whyDialog().open) writeLink(currentSection);
}

function renderScenario() {
  renderHead();
  renderVault();
  renderLadder();
}

function settle(t0: number) {
  const token = ++state.token;
  renderAll(true);
  if (!state.feedbackPending) {
    state.feedbackPending = true;
    afterPaint((t) => {
      probe.feedback.push(t - t0);
      state.feedbackPending = false;
    });
  }
  REVEAL_MS.forEach((ms, i) => {
    window.setTimeout(() => {
      if (token !== state.token) return;
      const card = $$<HTMLElement>(".agent-list .agent")[i];
      card.classList.remove("pending");
      if (i === REVEAL_MS.length - 1) {
        $<HTMLElement>(".agent-list").dataset.settled = "true";
        afterPaint((t) => probe.settle.push(t - t0));
      }
    }, ms);
  });
}

function select(branch: Branch, t0: number) {
  if (branch.id === state.branch.id) return;
  const previous = state.current;
  selectBranch(session, branch.id);
  persist();
  state.notice = null;
  syncState();
  state.previous = previous;
  settle(t0);
}

function switchScenario(id: string, t0: number) {
  if (id === scenario().id) return;
  enterScenario(session, id);
  persist();
  state.notice = null;
  syncState();
  renderScenario();
  settle(t0);
}

function wireRail() {
  const pickFrom = (root: HTMLElement, focus: boolean) => {
    root.addEventListener("click", (ev) => {
      const stop = (ev.target as HTMLElement).closest<HTMLElement>("[data-branch]");
      const branch = scenario().branches.find((b) => b.id === stop?.dataset.branch);
      if (!branch) return;
      select(branch, performance.now());
      if (focus) $<HTMLElement>(`[data-branch=${branch.id}]`, root).focus();
    });
    root.addEventListener("keydown", (ev) => {
      const stop = (ev.target as HTMLElement).closest<HTMLElement>("[data-branch]");
      if (!stop) return;
      const branches = scenario().branches;
      const i = branches.findIndex((b) => b.id === stop.dataset.branch);
      const step = ev.key === "ArrowRight" || ev.key === "ArrowDown" ? 1 : ev.key === "ArrowLeft" || ev.key === "ArrowUp" ? -1 : 0;
      if (step === 0) return;
      ev.preventDefault();
      const next = branches[(i + step + branches.length) % branches.length];
      select(next, performance.now());
      if (focus) $<HTMLElement>(`[data-branch=${next.id}]`, root).focus();
    });
  };
  pickFrom($<HTMLElement>(".rail"), true);
  pickFrom($<HTMLElement>(".why-switch"), true);
}

function wireScenarios() {
  const group = $<HTMLElement>(".scenarios");
  group.addEventListener("click", (ev) => {
    const tab = (ev.target as HTMLElement).closest<HTMLElement>(".scn");
    if (tab?.dataset.scenario) switchScenario(tab.dataset.scenario, performance.now());
  });
  group.addEventListener("keydown", (ev) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(ev.key)) return;
    ev.preventDefault();
    const i = SCENARIOS.findIndex((s) => s.id === scenario().id);
    const next = SCENARIOS[(i + 1) % SCENARIOS.length];
    switchScenario(next.id, performance.now());
    $<HTMLElement>(`.scn[data-scenario=${next.id}]`).focus();
  });
}

const whyDialog = () => $<HTMLDialogElement>("dialog.why");
let currentSection: string = SECTIONS[0][0];

let placedAt = -1;

function writeLink(section: string | null) {
  const hash = section ? linkTo(session, section) : "";
  window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${hash}`);
}

function markSection(section: string) {
  currentSection = section;
  const nav = $<HTMLElement>(".why-nav");
  $$<HTMLElement>("a", nav).forEach((a) => a.toggleAttribute("aria-current", a.dataset.section === currentSection));
  const strip = nav.getBoundingClientRect();
  const tab = $<HTMLElement>("a[aria-current]", nav).getBoundingClientRect();
  nav.scrollLeft += tab.left - strip.left - (strip.width - tab.width) / 2;
}

function showSection(section: string) {
  markSection(SECTIONS.some(([id]) => id === section) ? section : SECTIONS[0][0]);
  const body = $<HTMLElement>(".why-body");
  const target = $<HTMLElement>(`[data-section=${currentSection}]`, body);
  body.scrollTop = target.offsetTop - parseFloat(getComputedStyle(body).paddingTop);
  placedAt = body.scrollTop;
}

function followScroll() {
  const body = $<HTMLElement>(".why-body");
  if (!whyDialog().open || Math.abs(body.scrollTop - placedAt) < 1) return;
  placedAt = -1;
  const sections = $$<HTMLElement>(":scope > section", body);
  const atEnd = body.scrollTop + body.clientHeight >= body.scrollHeight - 1;
  const reading = body.scrollTop + parseFloat(getComputedStyle(body).paddingTop) + body.clientHeight / 3;
  const inView = atEnd ? sections[sections.length - 1] : (sections.filter((el) => el.offsetTop <= reading).pop() ?? sections[0]);
  if (inView.dataset.section === currentSection) return;
  markSection(inView.dataset.section!);
  writeLink(currentSection);
}

function openWhy(section: string) {
  const dialog = whyDialog();
  if (!dialog.open) {
    dialog.showModal();
    $<HTMLElement>(`.why-switch [data-branch=${state.branch.id}]`).focus();
  }
  showSection(section);
  writeLink(currentSection);
}

function wireWhy() {
  const dialog = whyDialog();
  $<HTMLButtonElement>("[data-testid=why-open]").addEventListener("click", () => openWhy(SECTIONS[0][0]));
  dialog.addEventListener("click", (ev) => {
    const target = ev.target as HTMLElement;
    const section = target.closest<HTMLElement>(".why-nav a")?.dataset.section;
    if (section) {
      ev.preventDefault();
      openWhy(section);
      return;
    }
    if (target === dialog || target.closest("[data-action=close-why]")) dialog.close();
  });
  dialog.addEventListener("close", () => writeLink(null));
  let settling = 0;
  $<HTMLElement>(".why-body").addEventListener("scroll", () => {
    window.clearTimeout(settling);
    settling = window.setTimeout(followScroll, 120);
  });
  window.addEventListener("hashchange", () => {
    const link = parseLink(window.location.hash);
    const refused = applyLink(link);
    const dossier = $<HTMLDialogElement>("dialog.dossier");
    if (dossier.open) dossier.close();
    state.notice = refused ? { text: refused, go: null } : null;
    syncState();
    renderScenario();
    settle(performance.now());
    if (link.why !== null) openWhy(link.why || SECTIONS[0][0]);
    else if (dialog.open) dialog.close();
  });
}

let lastDossier: ReturnType<typeof buildDossier> | null = null;

function lock() {
  if (shared() || !state.current.supported || isLocked(session)) return;
  const s = scenario();
  const i = SCENARIOS.findIndex((x) => x.id === s.id);
  const next = SCENARIOS[i + 1];
  const replaced = s.branches.find((b) => b.id === session.locked.get(s.id));
  const cleared = lockCurrent(session);
  persist();
  const letter = state.branch.letter;
  state.notice = !next
    ? { text: `Locked ${letter}.`, go: null }
    : cleared.length
      ? { text: `Locked ${letter}. Game ${next.game.number} choices cleared · they were built on ${replaced ? replaced.name : "the default preview"}.`, go: next.id }
      : { text: `Locked ${letter}. Game ${next.game.number} now continues from this line.`, go: next.id };
  renderRail();
  renderCost();
  renderDecision();
  renderSaved();
}

function showDraft(text: string) {
  state.notice = { text, go: null };
  syncState();
  renderScenario();
  settle(performance.now());
}

function reset() {
  resetSession(own, store);
  showDraft("Series reset · no line is locked.");
}

function leaveShared() {
  session = own;
  showDraft("Back on your own draft.");
}

function fillDossier() {
  const id = lockedId();
  const locked = id ? evalOf(state.room, scenario().branches.find((b) => b.id === id)!) : null;
  lastDossier = buildDossier(state.room, state.current, allEvals().filter((e) => e.branch.id !== state.branch.id), state.judged, locked);
  $(".dossier-body").innerHTML = lastDossier.body;
}

function emptyDossier() {
  lastDossier = null;
  $(".dossier-body").innerHTML = "";
}

function wireActions() {
  const dialog = $<HTMLDialogElement>("dialog.dossier");
  $<HTMLButtonElement>("[data-testid=prep-line]").addEventListener("click", () => {
    const t0 = performance.now();
    fillDossier();
    dialog.showModal();
    afterPaint((t) => probe.preview.push(t - t0));
  });
  dialog.addEventListener("close", emptyDossier);
  window.addEventListener("beforeprint", fillDossier);
  window.addEventListener("afterprint", () => {
    if (!dialog.open) emptyDossier();
  });
  $<HTMLButtonElement>("[data-testid=leave-shared]").addEventListener("click", leaveShared);
  $<HTMLButtonElement>("[data-testid=lock-line]").addEventListener("click", lock);
  $<HTMLButtonElement>("[data-testid=reset-session]").addEventListener("click", reset);
  $<HTMLElement>("[data-testid=notice]").addEventListener("click", (ev) => {
    const go = (ev.target as HTMLElement).closest<HTMLElement>("[data-go]")?.dataset.go;
    if (go) switchScenario(go, performance.now());
  });
  dialog.addEventListener("click", (ev) => {
    const action = (ev.target as HTMLElement).closest<HTMLElement>("[data-action]")?.dataset.action;
    if (action === "close") dialog.close();
    if (action === "print") window.print();
    if (action === "download" && lastDossier) {
      const t0 = performance.now();
      const url = URL.createObjectURL(new Blob([lastDossier.document], { type: "text/html" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = lastDossier.filename;
      document.body.append(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      probe.export.push(performance.now() - t0);
    }
  });
}

function probeState(): ProbeState {
  const s = scenario();
  const e = state.current;
  const prep = prepCall();
  const g5 = $$<HTMLElement>("#app *").filter((el) => el.children.length === 0 && !el.closest("dialog.dossier") && /\b(Game 5|G5)\b/.test(el.textContent ?? ""));
  const g5Guaranteed = g5.some((el) => !el.closest("[data-conditional=true]"));
  const nextGame = futureGames(s)[0]?.number;
  const nextCells = $$<HTMLElement>(`.pools td[data-game=g${nextGame}]`);
  const note = banNote();
  const text = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();
  return {
    scenario: s.id,
    locks: $$(".vault .lock").length,
    branch: e.branch.id,
    supported: e.supported,
    response: e.projection.response.map((c) => c.champion),
    pools: $$<HTMLElement>(".pools td").map((td) => `${td.dataset.game}${td.dataset.role}:${td.dataset.us}|${td.dataset.them}`).join(";"),
    macro: document.querySelector("[data-testid=macro-band]") ? $$<HTMLElement>("[data-testid=macro-band] b").map((b) => b.textContent).join(" | ") : null,
    gold: document.querySelector("[data-testid=gold-14]")?.textContent ?? null,
    stamp: ($(".refuse .stamp")?.textContent ?? "") === "Needs a scrim · Off support",
    lockDisabled: $<HTMLButtonElement>("[data-testid=lock-line]").disabled,
    locked: $<HTMLButtonElement>("[data-testid=lock-line]").textContent === "Locked ✓",
    lockedBranch: $<HTMLElement>(".rail .stop.locked")?.dataset.branch ?? null,
    planners: state.judged.map((j) => ({ id: j.spec.id, status: j.status, line: lineText(j.line), call: j.call })),
    callChange: $<HTMLElement>(".callbox").dataset.change ?? "",
    prepLine: prep ? lineText(prep.line) : "",
    coachLine: lineText(e.projection.line),
    banChip: Boolean(document.querySelector("[data-testid=ban-chip]")?.textContent?.includes(note.text)),
    banReturnsNext: nextCells.some((td) => (td.dataset.us ?? "").split(",").includes(s.ban)),
    g5Guaranteed,
    sourceBadge: $("[data-testid=source-badge]").textContent?.trim() ?? "",
    refusals: [...e.refusals, ...state.judged.filter((j) => j.status !== "scored").flatMap((j) => j.reasons)],
    carry: $<HTMLElement>("[data-testid=carry]").hidden ? null : $("[data-testid=carry]").textContent,
    consequence: $$(".consequence span").map(text).join(" | "),
    lockWhy: $<HTMLElement>(".lock-why").hidden ? null : $(".lock-why").textContent,
    alternative: $<HTMLElement>(".cost").dataset.alternative ?? "",
    cost: Object.fromEntries($$<HTMLElement>(".cost tbody tr").map((tr) => [tr.dataset.row!, $$("td", tr).map(text)])),
    cardRefusals: Object.fromEntries($$<HTMLElement>(".rail .stop").map((stop) => [stop.dataset.branch!, $$(".stop-refusal span", stop).map(text)])),
    saved: !$<HTMLElement>("[data-testid=saved]").hidden,
    shared: shared(),
    notice: $<HTMLElement>("[data-testid=notice]").hidden ? null : text($("[data-testid=notice] span")),
    whyOpen: whyDialog().open,
    whySection: whyDialog().open ? currentSection : null,
    hash: window.location.hash,
    vaultG3: $$<HTMLElement>(".vault-row").filter((r) => r.querySelector(".vault-g")?.textContent?.startsWith("G3")).flatMap((r) => $$<HTMLElement>(".lock", r).map((li) => li.dataset.champ ?? "")),
  };
}

shell();
renderScenario();
renderAll(false);
wireRail();
wireScenarios();
wireWhy();
wireActions();
if (opening.why !== null) openWhy(opening.why || SECTIONS[0][0]);
probe.ready = performance.now();
document.documentElement.dataset.ready = "true";
