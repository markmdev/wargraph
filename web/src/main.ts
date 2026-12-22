import "./style.css";
import "./decision.css";
import "./cost.css";
import "./pool.css";
import "./setup.css";
import "./sheet.css";
import "./evidence.css";
import "./dossier.css";
import { mountBoard, renderBoard } from "./board.ts";
import type { Role } from "./champions.ts";
import { mountCost, renderCost } from "./cost.ts";
import { $ } from "./dom.ts";
import { closeDossier, mountDossier, openDossier } from "./dossier-dialog.ts";
import { closeEvidence, evidenceSection, isSection, mountEvidence, openEvidence, renderEvidence } from "./evidence.ts";
import { DRAFT_ORDER, other } from "./fearless.ts";
import { watchPortraits } from "./faces.ts";
import { decodeLink, encodeLink, type Link } from "./link.ts";
import { editOwnTeams } from "./own.ts";
import { mountPool, resetPoolFilter } from "./pool.ts";
import { installProbe, type ProbeState } from "./probe.ts";
import { applyAction, autoDraftRemaining, lineLetter, lockGame, pinLine, reopenGame, restoreLine, setAssignment, STARTER_SERIES, undoAction, type SeriesState } from "./series.ts";
import { seriesTeamName, sideTeam } from "./scenario.ts";
import { guardStore, openSession, resetSession, restoreSession, saveSession, type Session, type StorageFailure } from "./session.ts";
import { mountSetup, openSetup } from "./setup.ts";
import { SHOWCASE_SERIES } from "./showcase.ts";
import { mountShell, renderShell, type Setup } from "./shell.ts";
import { buildView, sideLabel, stepLabel, type DeskActions, type DeskView, type Example, type Notice } from "./view.ts";
import { buildWorld, comfortToday, knownLeft, lineText } from "./warroom.ts";

const UNSAVED: Record<StorageFailure, string> = {
  full: "Not saved · this tab's storage is full",
  blocked: "Not saved · tab storage is blocked",
};
const RESET_REFUSED = "Couldn't clear tab storage. A saved draft may return on reload.";

const world = buildWorld();
const store = guardStore(() => window.sessionStorage);
const own = restoreSession(store);
let session = own;
const ui = { game: null as number | null, target: null as Role | null, notice: null as Notice | null, broken: null as string | null };
let replaced: { session: Session; said: string } | null = null;

const shared = () => session !== own;
const info = (text: string): Notice => ({ text, tone: "info" });
const warn = (text: string): Notice => ({ text, tone: "warn" });
const offerUndo = (): Notice | null => (replaced ? { text: replaced.said, tone: "info", undo: true } : null);
const versus = (series: SeriesState) => `${seriesTeamName(series, series.teamA)} vs ${seriesTeamName(series, series.teamB)}`;
const readLink = () => (window.location.hash ? decodeLink(window.location.hash) : null);
const linkTo = (section: string | null = evidenceSection()) => encodeLink(session.series, { line: session.line, game: ui.game, section });

function persist() {
  if (!shared()) saveSession(own, store);
}

const EXAMPLES: Record<Example, SeriesState> = { showcase: SHOWCASE_SERIES, synthetic: STARTER_SERIES };
const untouched = () => Object.values(EXAMPLES).some((series) => encodeLink(own.series) === encodeLink(series));

function applyLink(link: Link | null): string | null {
  session = own;
  ui.game = null;
  if (!link) return null;
  if (!link.ok || (link.section && !isSection(link.section))) return untouched() ? "This link is broken. Here’s an example series." : "This link is broken. Here’s your own draft.";
  session = openSession(link.series, link.line);
  ui.game = link.game;
  return null;
}

function writeLink(section: string | null) {
  const hash = section || shared() ? linkTo(section) : "";
  if (hash === window.location.hash) return;
  window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${hash}`);
}

function look(): DeskView {
  return buildView(world, {
    series: session.series,
    line: session.line,
    game: ui.game,
    shared: shared(),
    target: ui.target,
    notice: ui.notice,
    unsaved: !shared() && store.failure ? UNSAVED[store.failure] : null,
    broken: ui.broken,
  });
}

const opening = readLink();
const openingRefused = applyLink(opening);
ui.broken = openingRefused;
let view = look();

function probeState(): ProbeState {
  const { room, current, step } = view;
  const next = current.pools.next;
  const today = comfortToday(room, current, "us");
  return {
    game: room.game.number,
    locks: room.locks.size,
    line: current.letter,
    step: step ? stepLabel(step) : null,
    set: current.actions.length,
    supported: current.supported,
    response: current.projection.response.map((c) => c.champion),
    coachLine: lineText(current.projection.line),
    refusals: current.refusals,
    nextComfort: next ? [knownLeft(room, next, "us"), knownLeft(room, next, "them")] : null,
    today: [today.comfort, today.picks],
    own: room.record === null,
    shared: shared(),
    review: view.review,
    whyOpen: evidenceSection() !== null,
    whySection: evidenceSection(),
    hash: window.location.hash,
  };
}

installProbe(probeState);

function refresh() {
  view = look();
  renderShell(view);
  renderBoard(view);
  renderCost(view);
  renderEvidence(view);
  document.documentElement.dataset.boardLine = view.current.letter ?? "draft";
  document.documentElement.dataset.boardGame = String(view.room.game.number);
  writeLink(evidenceSection());
}

function commit(series: SeriesState, notice: Notice | null = null) {
  own.series = series;
  own.line = null;
  replaced = null;
  ui.target = null;
  ui.notice = notice;
  ui.broken = null;
  persist();
  refresh();
}

function replaceSeries(said: string, load: () => Notice | null) {
  const before = { ...own };
  const worthKeeping = !untouched();
  session = own;
  ui.game = null;
  ui.target = null;
  ui.broken = null;
  resetPoolFilter();
  const notice = load() ?? info(said);
  replaced = worthKeeping ? { session: before, said } : null;
  ui.notice = replaced ? { ...notice, undo: true } : notice;
  refresh();
}

const drafting = () => (own.line ? restoreLine(own.series, own.line) : own.series);

const actions: DeskActions = {
  play(champion, role) {
    if (!view.editable || !view.step) return;
    const picked = view.step.kind === "pick" ? (ui.target ?? role ?? undefined) : undefined;
    resetPoolFilter();
    commit(applyAction(drafting(), champion, picked), own.line ? info(`Continuing from line ${own.line}`) : null);
  },
  target(role) {
    if (!view.editable) return;
    ui.target = role;
    refresh();
  },
  undo() {
    if (view.editable && view.current.actions.length > 0) commit(undoAction(drafting()));
  },
  reopen() {
    if (!view.canReopen) return;
    const reopened = reopenGame(own.series);
    ui.game = null;
    commit(reopened, info(`Reopened Game ${reopened.game!.number}`));
  },
  autoDraft() {
    if (view.editable) commit(autoDraftRemaining(drafting(), world));
  },
  pin() {
    if (!view.editable || own.line || view.pinBlocked) return;
    const letter = lineLetter(own.series.pinnedLines.length);
    commit(pinLine(own.series), info(`Pinned as line ${letter}`));
  },
  swap(what) {
    if (!view.assignable) return;
    const { us, game } = view.room;
    const series = setAssignment(own.series, { firstSide: what === "sides" ? other(us) : us, firstPick: other(game.firstPick) });
    const next = series.game!;
    const said = what === "sides"
      ? `${seriesTeamName(series, series.teamA)} now on ${sideLabel(other(us)).toLowerCase()} side`
      : `${seriesTeamName(series, sideTeam(next, next.firstPick).id)} now picks first`;
    commit(series, info(said));
  },
  viewLine(letter) {
    if (view.review || session.line === letter) return;
    session.line = letter;
    ui.target = null;
    ui.notice = shared() ? null : offerUndo();
    persist();
    refresh();
  },
  lock(winnerTeamId) {
    if (!view.editable || view.current.actions.length !== DRAFT_ORDER.length || (own.line && !view.current.supported)) return;
    const number = view.room.game.number;
    ui.game = null;
    commit(lockGame(drafting(), winnerTeamId), { text: `Game ${number} locked · ${seriesTeamName(own.series, winnerTeamId)} won`, tone: "locked" });
  },
  openGame(number) {
    const live = session.series.game?.number ?? null;
    ui.game = number === live ? null : number;
    ui.target = null;
    ui.notice = shared() ? null : offerUndo();
    refresh();
  },
  startSeries(series) {
    replaceSeries(`New series · ${versus(series)}`, () => {
      own.series = series;
      own.line = null;
      persist();
      return null;
    });
  },
  editTeams(teams) {
    if (!shared()) commit(editOwnTeams(own.series, teams), info("Teams and pools saved"));
  },
  loadExample(which) {
    replaceSeries(which === "synthetic" ? "Synthetic example loaded" : "Example series loaded", () => {
      if (which === "showcase") return resetSession(own, store) ? warn(RESET_REFUSED) : null;
      own.series = EXAMPLES[which];
      own.line = null;
      persist();
      return null;
    });
  },
  restoreSeries() {
    if (!replaced || shared()) return;
    Object.assign(own, replaced.session);
    replaced = null;
    ui.game = null;
    ui.target = null;
    resetPoolFilter();
    ui.notice = info(`Restored ${versus(own.series)}`);
    persist();
    refresh();
  },
  copyLink() {
    const url = `${window.location.origin}${window.location.pathname}${linkTo()}`;
    const say = (notice: Notice) => {
      ui.notice = notice;
      refresh();
    };
    navigator.clipboard.writeText(url).then(
      () => say(info("Link copied")),
      () => say(warn("Couldn't copy the link from this tab")),
    );
  },
  leaveShared() {
    session = own;
    ui.game = null;
    ui.notice = info("Back on your own draft");
    refresh();
  },
  adoptShared() {
    if (!shared()) return;
    const { series, line } = session;
    replaceSeries("This draft is now yours to edit", () => {
      own.series = series;
      own.line = line;
      persist();
      return null;
    });
  },
  openEvidence() {
    openEvidence(view);
    writeLink(evidenceSection());
  },
  openDossier() {
    openDossier(view);
  },
};

function landLink(link: Link | null, refused: boolean) {
  if (link?.ok && link.section && isSection(link.section) && !refused) {
    openEvidence(view, link.section);
    writeLink(evidenceSection());
    return;
  }
  closeEvidence();
  if (refused) writeLink(null);
}

const setup: Setup = { start: () => openSetup(view, false), edit: () => openSetup(view, true) };
const app = $<HTMLElement>("#app");

mountShell(app, actions, setup);
mountPool(actions);
mountBoard(actions);
mountCost(actions, setup);
mountSetup(actions);
watchPortraits(app);
mountEvidence(actions, () => writeLink(null));
mountDossier(() => view, () => {});

window.addEventListener("hashchange", () => {
  const link = readLink();
  const refused = applyLink(link);
  closeDossier();
  ui.target = null;
  ui.notice = null;
  ui.broken = refused;
  refresh();
  landLink(link, refused !== null);
});

window.addEventListener("keydown", (ev) => {
  const at = ev.target as HTMLElement;
  const typing = at.closest("dialog[open]") !== null || !!at.closest("input")?.value;
  if ((ev.metaKey || ev.ctrlKey) && !ev.shiftKey && ev.key === "z" && !typing) {
    ev.preventDefault();
    if (replaced && !shared()) actions.restoreSeries();
    else if (view.editable && view.current.actions.length > 0) actions.undo();
    else if (view.canReopen && (!view.review || !own.series.game)) actions.reopen();
  }
});

refresh();
landLink(opening, openingRefused !== null);
document.documentElement.dataset.ready = "true";
