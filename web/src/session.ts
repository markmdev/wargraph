import type { Scenario } from "./scenario.ts";

export interface Session {
  scenario: string;
  selected: Map<string, string>;
  locked: Map<string, string>;
}

export function openSession(scenarios: readonly Scenario[]): Session {
  return { scenario: scenarios[0].id, selected: new Map(scenarios.map((s) => [s.id, s.branches[0].id])), locked: new Map() };
}

export const selectedBranch = (s: Session) => s.selected.get(s.scenario)!;

export const isLocked = (s: Session) => s.locked.get(s.scenario) === selectedBranch(s);

export function selectBranch(s: Session, branch: string) {
  s.selected.set(s.scenario, branch);
}

export function switchScenario(s: Session, scenario: string) {
  s.scenario = scenario;
  const locked = s.locked.get(scenario);
  if (locked) s.selected.set(scenario, locked);
}

export function lockCurrent(s: Session) {
  s.locked.set(s.scenario, selectedBranch(s));
}
