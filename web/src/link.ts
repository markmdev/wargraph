import type { Scenario } from "./scenario.ts";
import { openSession, selectBranch, selectedBranch, switchScenario, type Lockable, type Session } from "./session.ts";

export interface Link {
  why: string | null;
  game: string | null;
  line: string | null;
  basis: string | null;
}

export interface LinkView {
  section: string;
  game: string;
  line: string;
  basis: string | null;
}

export interface LinkTarget {
  session: Session;
  shared: boolean;
}

export function parseLink(hash: string): Link {
  const q = new URLSearchParams(hash.replace(/^#/, ""));
  return { why: q.get("why"), game: q.get("game"), line: q.get("line"), basis: q.get("basis") };
}

export const formatLink = (view: LinkView) => `#why=${view.section}&game=${view.game}&line=${view.line}${view.basis === null ? "" : `&basis=${view.basis}`}`;

const gameBefore = (s: Session, game: string): string | undefined => s.order[s.order.indexOf(game) - 1];

export function basisOf(s: Session, game: string): string | null {
  const before = gameBefore(s, game);
  return (before && s.locked.get(before)) ?? null;
}

export const linkTo = (s: Session, section: string) => formatLink({ section, game: s.scenario, line: selectedBranch(s), basis: basisOf(s, s.scenario) });

export function followLink(link: Link, own: Session, scenarios: readonly Scenario[], lockable: Lockable): LinkTarget | null {
  const game = link.game;
  if (game === null || !own.order.includes(game)) return null;
  const line = link.line ?? own.selected.get(game)!;
  if (!own.branches.get(game)!.includes(line)) return null;
  const before = gameBefore(own, game);
  if (link.basis !== null && !(before && own.branches.get(before)!.includes(link.basis) && lockable(openSession(scenarios), before, link.basis))) return null;
  if (link.basis === basisOf(own, game)) {
    switchScenario(own, game);
    selectBranch(own, line);
    return { session: own, shared: false };
  }
  const shared = openSession(scenarios);
  if (before && link.basis !== null) {
    shared.selected.set(before, link.basis);
    shared.locked.set(before, link.basis);
  }
  shared.scenario = game;
  shared.selected.set(game, line);
  return { session: shared, shared: true };
}
