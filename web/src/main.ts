import "./style.css";
import "./layout.css";
import "./responsive.css";
import "./prod.css";
import { ROLES, ROLE_LABEL, champ, type Role } from "./champions.ts";
import { FLOOR } from "./cohort.ts";
import { buildDossier, columnTitle, dragonLabels, SOURCE_LABEL } from "./dossier.ts";
import { other, picksOf, type Action } from "./fearless.ts";
import { THEM, US } from "./history.ts";
import { goldText } from "./macro.ts";
import { compete, lineText, MAX_CHANGES, type Judged } from "./planners.ts";
import { futureGames, PATCH, SCENARIOS, sideTeam, type Branch } from "./scenario.ts";
import { goldChart, goldSpan, schematic } from "./schematic.ts";
import { carryBanner, resolveScenario } from "./series.ts";
import { isLocked, lockCurrent, openSession, selectBranch, selectedBranch, switchScenario as enterScenario } from "./session.ts";
import { roleGlyphPath } from "./svg.ts";
import { buildWorld, evaluateBranch, openRoom, type BranchEval, type PoolColumn, type Room } from "./warroom.ts";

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

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const $ = <T extends Element>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const $$ = <T extends Element>(sel: string, root: ParentNode = document) => Array.from(root.querySelectorAll<T>(sel));

const glyph = (role: Role, size = 12, cls = "") => {
  const r = size / 2;
  return `<svg class="glyph g-${role.toLowerCase()} ${cls}" width="${size}" height="${size}" viewBox="${-r - 1} ${-r - 1} ${size + 2} ${size + 2}" aria-hidden="true"><path d="${roleGlyphPath(role, r)}"/></svg>`;
};

const world = buildWorld();
const session = openSession(SCENARIOS);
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

const firstRoom = roomFor(SCENARIOS[0].id);
const state = {
  room: firstRoom,
  branch: SCENARIOS[0].branches[0],
  current: evalOf(firstRoom, SCENARIOS[0].branches[0]),
  judged: new Array<Judged>(),
  previous: null as BranchEval | null,
  token: 0,
  feedbackPending: false,
  hover: null as string | null,
};
state.judged = compete(state.room, state.current.projection.line);

const scenario = () => state.room.scenario;
const short = (team: string) => (team === US ? "CV" : "HF");

const probe: Probe = { ready: 0, feedback: [], settle: [], preview: [], export: [], state: () => probeState() };
window.__wargraph = probe;

const afterPaint = (fn: (t: number) => void) => requestAnimationFrame(() => fn(performance.now()));

function shell() {
  const tabs = SCENARIOS.map((s) => `<button type="button" role="radio" class="scn" data-scenario="${s.id}" aria-label="${esc(s.tab)}"><span class="long">${esc(s.tab)}</span><span class="short">${esc(s.tabShort)}</span></button>`).join("");
  $("#app").innerHTML = `
  <header class="topbar">
    <a class="brand" href="/" aria-label="WARGRAPH home"><svg viewBox="0 0 24 24" class="brand-mark" aria-hidden="true"><path d="M4 18 L9 8 L14 14 L20 5"/><circle cx="4" cy="18" r="1.6"/><circle cx="9" cy="8" r="1.6"/><circle cx="14" cy="14" r="1.6"/><circle cx="20" cy="5" r="1.6"/></svg><span class="brand-word">WARGRAPH</span></a>
    <nav class="crumbs" aria-label="Context"><span class="crumb-lead">Series prep</span><i class="crumb-lead"></i><span class="crumb-teams">${US} vs ${THEM}</span><i></i><span class="crumb-format">Bo5 · Full Fearless</span></nav>
    <div class="scenarios" role="radiogroup" aria-label="Simulated series scenario">${tabs}</div>
    <div class="score" aria-label="Series score"></div>
    <div class="patch">Patch ${PATCH}</div>
    <nav class="toplinks" aria-label="Evidence">
      <a href="/results" aria-label="Backtest and method"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20 V13 M10 20 V8 M16 20 V11 M22 20 V4"/></svg><span>Backtest</span></a>
      <a href="/verified" aria-label="Judge receipts sign-in"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11 V7 a4 4 0 0 1 8 0 V11"/></svg><span>Judges</span></a>
    </nav>
    <div class="source-badge" data-testid="source-badge" title="Invented teams, champions and games. No match data.">${SOURCE_LABEL}</div>
  </header>
  <main class="stage">
    <section class="left">
      <div class="head">
        <div>
          <p class="eyebrow"><span class="us-dot"></span><span class="long seat"></span><span class="short seat-short"></span> <span class="dim selection"></span></p>
          <h1 data-testid="hero-title"></h1>
        </div>
        <ol class="ladder" aria-label="Series path"></ol>
      </div>
      <section class="vault" data-testid="vault" aria-label="Fearless vault"></section>
      <div class="mid">
        <section class="draft" data-testid="draft" aria-label="Current draft"></section>
        <section class="macro" data-testid="macro" aria-label="Macro pressure"></section>
      </div>
      <section class="rail" data-testid="rail" aria-label="Draft line"></section>
      <section class="pools" data-testid="pools" aria-label="Remaining legal pools"></section>
    </section>
    <aside class="right">
      <section class="answer" data-testid="answer"></section>
      <section class="strategists" data-testid="strategists">
        <div class="sec-head"><h2>Draft strategists</h2><span class="sub">Same legal tree · ≤${MAX_CHANGES} changes · referee decides</span></div>
        <div class="agent-list" data-settled="false"></div>
      </section>
      <section class="actions">
        <div class="callbox" data-change=""></div>
        <p class="consequence" data-testid="consequence"></p>
        <div class="buttons">
          <button type="button" class="btn primary" data-testid="prep-line">Prep this line</button>
          <button type="button" class="btn ghost" data-testid="lock-line">Lock this line</button>
        </div>
        <p class="lock-why" data-testid="lock-why" hidden></p>
      </section>
    </aside>
  </main>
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
  $(".score").innerHTML = `<span class="t-us">CV</span><b>${s.score[0]}</b><em>–</em><b>${s.score[1]}</b><span class="t-them">HF</span>`;
  $$<HTMLButtonElement>(".scn").forEach((b) => {
    const on = b.dataset.scenario === s.id;
    b.setAttribute("aria-checked", String(on));
    b.tabIndex = on ? 0 : -1;
    b.classList.toggle("on", on);
  });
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
        return `<li class="lock ${teamOf(a)}" data-champ="${esc(a.champion)}" title="${esc(a.champion)} · ${ROLE_LABEL[a.role ?? c.role]}">${glyph(a.role ?? c.role, 11)}<span class="nm">${esc(a.champion)}</span><span class="tag" aria-hidden="true">${esc(a.champion.slice(0, 4))}</span></li>`;
      })
      .join("")}</ul></div>`;
  }).join("");
  const n = state.room.locks.size;
  const carry = carryBanner(s, SCENARIOS);
  const banner = carry ? `<p class="carry ${s.basis ? "on" : ""}" data-testid="carry">${esc(carry)}</p>` : "";
  $<HTMLElement>(".vault").dataset.rows = String(s.prior.length);
  $(".vault").innerHTML = `<div class="sec-head"><h2>Fearless vault</h2><span class="sub"><b>${n}</b> picks locked for both teams in Games ${s.game.number}–5 · bans never carry</span></div>${banner}${rows}`;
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
      return `<li class="ban ${projected ? "proj" : ""} ${current ? "carry" : ""}" ${current ? `data-testid="ban-chip"${note.conditional ? ' data-conditional="true"' : ""}` : ""}>${glyph(champ(a.champion).role, 10)}<span>${esc(a.champion)}</span>${current ? `<em>${esc(note.text)}</em>` : ""}</li>`;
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
  $(".draft").innerHTML = `<div class="sec-head"><h2>Game ${s.game.number} draft</h2><span class="sub">${s.game.actions.length} of 20 steps locked · rest projected</span></div>
    <div class="sides">${draftSide(e, "blue")}${draftSide(e, "red")}</div>`;
}

function renderAnswer(e: BranchEval) {
  const s = scenario();
  const rows = e.projection.response
    .map((c, i) => {
      const lo = Math.floor(c.p * 20) * 5;
      return `<li data-champ="${esc(c.champion)}"><span class="rk">${i + 1}</span>${glyph(c.role, 13)}<span class="nm">${esc(c.champion)}</span><span class="rl">${ROLE_LABEL[c.role]}</span><span class="bar"><i style="width:${Math.min(100, c.p * 300)}%"></i></span><span class="pb">${lo}–${lo + 5}%</span></li>`;
    })
    .join("");
  const theirSide = other(s.game.us);
  const before = picksOf(s.game.actions, theirSide).length;
  $(".answer").innerHTML = `<div class="sec-head"><h2>${THEM} answer</h2><span class="sub live"><i></i>Synthetic policy · ${theirSide} pick ${before + 1}</span></div>
    <ol class="resp">${rows}</ol>
    <p class="foot">Fit on earlier games only · legal champions only · team pool with league backoff</p>`;
}

function renderRail() {
  const s = scenario();
  const e = state.current;
  const stops = s.branches.map((b) => {
    const ev = evalOf(state.room, b);
    const sel = b.id === state.branch.id;
    return `<button type="button" role="radio" class="stop ${ev.supported ? "ok" : "off"} ${sel ? "sel" : ""}" aria-checked="${sel}" data-branch="${b.id}" tabindex="${sel ? 0 : -1}">
      <span class="stop-l">${b.letter}</span><span class="stop-t"><b>${esc(b.name)}</b><small>${ev.supported ? "Supported" : "Off support"}</small></span>
    </button>`;
  }).join("");
  $(".rail").innerHTML = `<div class="rail-head"><h2>Game ${s.game.number} line</h2><span class="sub">Drag or tap · ${esc(e.branch.intent)}</span></div>
    <div class="track" role="radiogroup" aria-label="Game ${s.game.number} branch"><div class="groove"></div><div class="handle" aria-hidden="true"></div>${stops}</div>`;
  placeHandle();
}

function placeHandle(x?: number) {
  const track = $<HTMLElement>(".track");
  const handle = $<HTMLElement>(".handle");
  if (!track || !handle) return;
  const target = $<HTMLElement>(`.stop[data-branch=${state.hover ?? state.branch.id}]`);
  const tr = track.getBoundingClientRect();
  const px = x ?? target.getBoundingClientRect().left - tr.left + 6;
  handle.style.transform = `translateX(${px}px)`;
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
  $(".pools").innerHTML = `<div class="sec-head"><h2>Remaining legal pools</h2><span class="sub">Comfort picks (10+ games) left after Fearless locks · <span class="k us">CV</span> <span class="k them">HF</span></span></div>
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
  const gold = supported ? goldChart(m.gold!, base.gold!) : `<div class="gold-off"><span class="long">No gold curve off support</span><span class="short">Withheld off support</span></div>`;
  const g14 = supported ? `<span class="g14" data-testid="gold-14">${goldText(m.gold!.median[14])}</span>` : "";
  $(".macro").innerHTML = `<div class="sec-head"><h2>Macro pressure</h2><span class="sub keep">First Dragon &amp; 14m Gold</span></div>
    <div class="macro-body ${supported ? "" : "is-off"}">
      <div class="macro-viz"><div class="schem-wrap">${schematic(m, supported ? m.rates : null, s.game.us)}</div>
      <div class="gold" data-testid="gold"><div class="gold-head"><span class="glabel"><span class="long">Earned gold · CV</span><span class="short">Gold @14</span></span>${g14}</div>${gold}</div></div>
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
      const right = j.status === "scored" ? `<div class="ag-score"><b>${j.band}</b><small><span class="long">${s.game.us} first dragon</span><span class="short">first dragon</span></small></div>` : `<span class="stamp small">Needs a scrim</span>`;
      const why = j.status === "scored" ? `${esc(j.spec.objective)} · ${j.changes === 0 ? "keeps your line" : `${j.changes} change${j.changes > 1 ? "s" : ""} to your line`}` : `Off support · ${esc(j.reasons.length > 1 ? `CV has under 10 games on ${j.reasons.length} of these picks` : j.reasons[0])}`;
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

function consequence(e: BranchEval): string {
  const now = e.projection.line.slice(0, 2);
  const names = now.map(([n]) => n).join(" + ");
  const next = e.pools.find((c) => !c.current);
  if (!next) return `Pick ${names} now`;
  const left = now.map(([, r]) => `${next.cells[r].us.length} ${ROLE_LABEL[r].toLowerCase()}`).join(" and ");
  const short = now.map(([, r]) => `${next.cells[r].us.length} ${r}`).join(" · ");
  return `<span class="long">Pick ${esc(names)} now → ${next.conditional ? `if Game ${next.game} happens` : `in Game ${next.game}`} CV keeps ${left} comfort picks</span><span class="short">${esc(names)} now → G${next.game}${next.conditional ? " if 2–2" : ""}: CV keeps ${short}</span>`;
}

function renderCall() {
  const e = state.current;
  const cons = $<HTMLElement>(".consequence");
  cons.innerHTML = consequence(e);
  cons.dataset.conditional = String(Boolean(e.pools.find((c) => !c.current)?.conditional));
  const why = $<HTMLElement>(".lock-why");
  why.hidden = e.supported;
  why.textContent = e.supported ? "" : `Can't lock · ${e.refusals[0] ?? "off support"} · band and gold hidden, answer shown`;
  const call = $<HTMLElement>(".callbox");
  const prep = prepCall();
  const coach = lineText(state.current.projection.line);
  const lock = $<HTMLButtonElement>("[data-testid=lock-line]");
  lock.disabled = !state.current.supported;
  lock.textContent = isLocked(session) && state.current.supported ? "Locked ✓" : "Lock this line";
  if (!prep) {
    call.dataset.change = "none";
    call.innerHTML = `<span class="chip warn">No scored line</span>`;
    return;
  }
  const changes = lineText(prep.line) !== coach;
  call.dataset.change = changes ? "changes" : "same";
  call.innerHTML = `<div class="call-top"><span class="chip ${changes ? "chip-call" : ""}"><span class="long">${changes ? "Prep call changes the line" : "Prep call keeps the line"}</span><span class="short">${changes ? "New line" : "Same line"}</span></span><span class="by">${esc(prep.spec.name)} · ${prep.band}</span></div>
    ${changes ? `<div class="from">${esc(coach)}</div>` : ""}<div class="to">${esc(lineText(prep.line))}</div>`;
}

function renderAll(pendingAgents: boolean) {
  const e = state.current;
  renderDraft(e);
  renderAnswer(e);
  renderMacro(e);
  renderPools(e);
  renderRail();
  renderAgents(pendingAgents);
  renderCall();
  $(".stage").classList.toggle("enter", pendingAgents);
  document.documentElement.dataset.branch = e.branch.id;
  document.documentElement.dataset.scenario = scenario().id;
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
  if (branch.id === state.branch.id && !state.hover) {
    placeHandle();
    return;
  }
  state.hover = null;
  state.previous = state.current;
  state.branch = branch;
  selectBranch(session, branch.id);
  state.current = evalOf(state.room, branch);
  state.judged = compete(state.room, state.current.projection.line);
  settle(t0);
}

function switchScenario(id: string, t0: number) {
  if (id === scenario().id) return;
  enterScenario(session, id);
  const room = roomFor(id);
  state.room = room;
  state.previous = null;
  state.hover = null;
  state.branch = room.scenario.branches.find((b) => b.id === selectedBranch(session))!;
  state.current = evalOf(room, state.branch);
  state.judged = compete(room, state.current.projection.line);
  renderHead();
  renderVault();
  renderLadder();
  settle(t0);
}

function nearestStop(clientX: number): Branch {
  const branches = scenario().branches;
  let best = branches[0];
  let dist = Infinity;
  for (const b of branches) {
    const r = $<HTMLElement>(`.stop[data-branch=${b.id}]`).getBoundingClientRect();
    const d = Math.abs(clientX - (r.left + r.width / 2));
    if (d < dist) {
      dist = d;
      best = b;
    }
  }
  return best;
}

function wireRail() {
  const rail = $<HTMLElement>(".rail");
  let drag: { id: number; startX: number; moved: boolean; t0: number } | null = null;
  rail.addEventListener("pointerdown", (ev) => {
    const track = (ev.target as HTMLElement).closest(".track");
    if (!track) return;
    ev.preventDefault();
    drag = { id: ev.pointerId, startX: ev.clientX, moved: false, t0: performance.now() };
    rail.setPointerCapture(ev.pointerId);
  });
  rail.addEventListener("pointermove", (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    if (!drag.moved && Math.abs(ev.clientX - drag.startX) < 4) return;
    const ts = performance.now();
    drag.moved = true;
    const tr = $<HTMLElement>(".track").getBoundingClientRect();
    const handle = $<HTMLElement>(".handle");
    handle.classList.add("dragging");
    placeHandle(Math.max(0, Math.min(tr.width - handle.offsetWidth, ev.clientX - tr.left - handle.offsetWidth / 2)));
    const near = nearestStop(ev.clientX);
    $$<HTMLElement>(".stop").forEach((s) => s.classList.toggle("hover", s.dataset.branch === near.id));
    if (!state.feedbackPending) {
      state.feedbackPending = true;
      afterPaint((t) => {
        probe.feedback.push(t - ts);
        state.feedbackPending = false;
      });
    }
  });
  const finish = (ev: PointerEvent) => {
    if (!drag || ev.pointerId !== drag.id) return;
    const branches = scenario().branches;
    const target = drag.moved
      ? nearestStop(ev.clientX)
      : (() => {
          const stop = document.elementsFromPoint(ev.clientX, ev.clientY).find((el) => el instanceof HTMLElement && el.classList.contains("stop")) as HTMLElement | undefined;
          return branches.find((b) => b.id === stop?.dataset.branch) ?? null;
        })();
    $(".handle")?.classList.remove("dragging");
    $$<HTMLElement>(".stop").forEach((s) => s.classList.remove("hover"));
    const t0 = drag.moved ? performance.now() : drag.t0;
    drag = null;
    if (target) select(target, t0);
    else placeHandle();
  };
  rail.addEventListener("pointerup", finish);
  rail.addEventListener("pointercancel", finish);
  rail.addEventListener("keydown", (ev) => {
    const stop = (ev.target as HTMLElement).closest<HTMLElement>(".stop");
    if (!stop) return;
    const branches = scenario().branches;
    const i = branches.findIndex((b) => b.id === stop.dataset.branch);
    const step = ev.key === "ArrowRight" || ev.key === "ArrowDown" ? 1 : ev.key === "ArrowLeft" || ev.key === "ArrowUp" ? -1 : 0;
    if (step === 0 && ev.key !== "Enter" && ev.key !== " ") return;
    ev.preventDefault();
    const next = branches[(i + step + branches.length) % branches.length];
    select(next, performance.now());
    $<HTMLElement>(`.stop[data-branch=${next.id}]`).focus();
  });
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

let lastDossier: ReturnType<typeof buildDossier> | null = null;

function wireActions() {
  const dialog = $<HTMLDialogElement>("dialog.dossier");
  $<HTMLButtonElement>("[data-testid=prep-line]").addEventListener("click", () => {
    const t0 = performance.now();
    const s = scenario();
    const lockedId = session.locked.get(s.id);
    const locked = lockedId ? evalOf(state.room, s.branches.find((b) => b.id === lockedId)!) : null;
    lastDossier = buildDossier(state.room, state.current, s.branches.filter((b) => b.id !== state.branch.id).map((b) => evalOf(state.room, b)), state.judged, locked);
    $(".dossier-body", dialog).innerHTML = lastDossier.body;
    dialog.showModal();
    afterPaint((t) => probe.preview.push(t - t0));
  });
  $<HTMLButtonElement>("[data-testid=lock-line]").addEventListener("click", () => {
    if (!state.current.supported) return;
    lockCurrent(session);
    renderCall();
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
  const g5 = $$<HTMLElement>("#app *").filter((el) => el.children.length === 0 && !el.closest("dialog") && /\b(Game 5|G5)\b/.test(el.textContent ?? ""));
  const g5Guaranteed = g5.some((el) => !el.closest("[data-conditional=true]"));
  const nextGame = futureGames(s)[0]?.number;
  const nextCells = $$<HTMLElement>(`.pools td[data-game=g${nextGame}]`);
  const note = banNote();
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
    planners: state.judged.map((j) => ({ id: j.spec.id, status: j.status, line: lineText(j.line), call: j.call })),
    callChange: $<HTMLElement>(".callbox").dataset.change ?? "",
    prepLine: prep ? lineText(prep.line) : "",
    coachLine: lineText(e.projection.line),
    banChip: Boolean(document.querySelector("[data-testid=ban-chip]")?.textContent?.includes(note.text)),
    banReturnsNext: nextCells.some((td) => (td.dataset.us ?? "").split(",").includes(s.ban)),
    g5Guaranteed,
    sourceBadge: $("[data-testid=source-badge]").textContent?.trim() ?? "",
    refusals: [...e.refusals, ...state.judged.filter((j) => j.status !== "scored").flatMap((j) => j.reasons)],
    carry: document.querySelector("[data-testid=carry]")?.textContent ?? null,
    consequence: $(".consequence .long").textContent ?? "",
    lockWhy: $<HTMLElement>(".lock-why").hidden ? null : $(".lock-why").textContent,
    vaultG3: $$<HTMLElement>(".vault-row").filter((r) => r.querySelector(".vault-g")?.textContent?.startsWith("G3")).flatMap((r) => $$<HTMLElement>(".lock", r).map((li) => li.dataset.champ ?? "")),
  };
}

shell();
renderHead();
renderVault();
renderLadder();
renderAll(false);
wireRail();
wireScenarios();
wireActions();
window.addEventListener("resize", () => placeHandle());
probe.ready = performance.now();
document.documentElement.dataset.ready = "true";
