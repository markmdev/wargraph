import type { Scenario } from "./scenario.ts";
import { openSession, selectBranch, selectedBranch, switchScenario, type Lockable, type Session } from "./session.ts";

export interface Link {
  why: string | null;
  game: string | null;
  line: string | null;
  basis: string | null;
  lock: string | null;
}

export interface LinkView {
  section: string;
  game: string;
  line: string;
  basis: string | null;
  lock: string | null;
}

export function parseLink(hash: string): Link {
  const q = new URLSearchParams(hash.replace(/^#/, ""));
  return { why: q.get("why"), game: q.get("game"), line: q.get("line"), basis: q.get("basis"), lock: q.get("lock") };
}

const param = (name: string, value: string | null) => (value === null ? "" : `&${name}=${value}`);

export const formatLink = (view: LinkView) => `#why=${view.section}&game=${view.game}&line=${view.line}${param("basis", view.basis)}${param("lock", view.lock)}`;

const gameBefore = (s: Session, game: string): string | undefined => s.order[s.order.indexOf(game) - 1];

export function basisOf(s: Session, game: string): string | null {
  const before = gameBefore(s, game);
  return (before && s.locked.get(before)) ?? null;
}

const lockOf = (s: Session, game: string): string | null => s.locked.get(game) ?? null;

export const linkTo = (s: Session, section: string) => formatLink({ section, game: s.scenario, line: selectedBranch(s), basis: basisOf(s, s.scenario), lock: lockOf(s, s.scenario) });

export function followLink(link: Link, own: Session, scenarios: readonly Scenario[], lockable: Lockable): Session | null {
  const game = link.game;
  if (game === null || !own.order.includes(game)) return null;
  const line = link.line ?? own.selected.get(game)!;
  if (!own.branches.get(game)!.includes(line)) return null;
  const view = openSession(scenarios);
  const before = gameBefore(own, game);
  if (link.basis !== null) {
    if (!(before && own.branches.get(before)!.includes(link.basis) && lockable(view, before, link.basis))) return null;
    view.selected.set(before, link.basis);
    view.locked.set(before, link.basis);
  }
  if (link.lock !== null) {
    if (!(own.branches.get(game)!.includes(link.lock) && lockable(view, game, link.lock))) return null;
    view.locked.set(game, link.lock);
  }
  if (link.basis === basisOf(own, game) && link.lock === lockOf(own, game)) {
    switchScenario(own, game);
    selectBranch(own, line);
    return own;
  }
  view.scenario = game;
  view.selected.set(game, line);
  return view;
}

export function openLink(link: Link, current: Session, own: Session, scenarios: readonly Scenario[], lockable: Lockable): { session: Session; refused: boolean } {
  const refused = { session: own, refused: true };
  if (link.game !== null) {
    const target = followLink(link, own, scenarios, lockable);
    return target ? { session: target, refused: false } : refused;
  }
  if (link.basis !== null || link.lock !== null) return refused;
  if (link.line === null) return { session: current, refused: false };
  if (!current.branches.get(current.scenario)!.includes(link.line)) return refused;
  selectBranch(current, link.line);
  return { session: current, refused: false };
}
