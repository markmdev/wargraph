import type { Scenario } from "./scenario.ts";

export interface Session {
  order: string[];
  branches: Map<string, string[]>;
  scenario: string;
  selected: Map<string, string>;
  locked: Map<string, string>;
}

export interface SessionStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type StorageFailure = "full" | "blocked";

export interface GuardedStore extends SessionStore {
  readonly failure: StorageFailure | null;
}

export type Lockable = (s: Session, scenario: string, branch: string) => boolean;

export const SESSION_KEY = "wargraph.session.v1";
const VERSION = 1;

export function guardStore(open: () => SessionStore): GuardedStore {
  let failure: StorageFailure | null = null;
  const refused = (error: unknown) => {
    if (!(error instanceof DOMException)) throw error;
    failure = error.name === "QuotaExceededError" ? "full" : "blocked";
  };
  return {
    get failure() {
      return failure;
    },
    getItem(key) {
      try {
        return open().getItem(key);
      } catch (error) {
        if (!(error instanceof DOMException)) throw error;
        return null;
      }
    },
    setItem(key, value) {
      try {
        open().setItem(key, value);
        failure = null;
      } catch (error) {
        refused(error);
      }
    },
    removeItem(key) {
      try {
        open().removeItem(key);
        failure = null;
      } catch (error) {
        refused(error);
      }
    },
  };
}

export function openSession(scenarios: readonly Scenario[]): Session {
  return {
    order: scenarios.map((s) => s.id),
    branches: new Map(scenarios.map((s) => [s.id, s.branches.map((b) => b.id)])),
    scenario: scenarios[0].id,
    selected: new Map(scenarios.map((s) => [s.id, s.branches[0].id])),
    locked: new Map(),
  };
}

const firstBranch = (s: Session, scenario: string) => s.branches.get(scenario)![0];

export const selectedBranch = (s: Session) => s.selected.get(s.scenario)!;

export const isLocked = (s: Session) => s.locked.get(s.scenario) === selectedBranch(s);

export const isPristine = (s: Session) => s.scenario === s.order[0] && s.locked.size === 0 && s.order.every((id) => s.selected.get(id) === firstBranch(s, id));

export function selectBranch(s: Session, branch: string) {
  s.selected.set(s.scenario, branch);
}

export function switchScenario(s: Session, scenario: string) {
  s.scenario = scenario;
  const locked = s.locked.get(scenario);
  if (locked) s.selected.set(scenario, locked);
}

function clearAfter(s: Session, scenario: string): string[] {
  const cleared: string[] = [];
  for (const later of s.order.slice(s.order.indexOf(scenario) + 1)) {
    if (s.locked.has(later) || s.selected.get(later) !== firstBranch(s, later)) cleared.push(later);
    s.locked.delete(later);
    s.selected.set(later, firstBranch(s, later));
  }
  return cleared;
}

export function lockCurrent(s: Session): string[] {
  const branch = selectedBranch(s);
  if (s.locked.get(s.scenario) === branch) return [];
  s.locked.set(s.scenario, branch);
  return clearAfter(s, s.scenario);
}

export function resetSession(s: Session, store: GuardedStore): StorageFailure | null {
  s.scenario = s.order[0];
  s.locked.clear();
  for (const id of s.order) s.selected.set(id, firstBranch(s, id));
  store.removeItem(SESSION_KEY);
  return store.failure;
}

const serialize = (s: Session) => JSON.stringify({ v: VERSION, scenario: s.scenario, selected: Object.fromEntries(s.selected), locked: Object.fromEntries(s.locked) });

export function saveSession(s: Session, store: SessionStore) {
  store.setItem(SESSION_KEY, serialize(s));
}

const record = (x: unknown): Record<string, unknown> | null => (typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : null);

function parse(raw: string): Record<string, unknown> | null {
  try {
    const data = record(JSON.parse(raw));
    return data?.v === VERSION ? data : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

export function restoreSession(scenarios: readonly Scenario[], store: SessionStore, lockable: Lockable): Session {
  const s = openSession(scenarios);
  const raw = store.getItem(SESSION_KEY);
  if (raw === null) return s;
  const data = parse(raw);
  const selected = record(data?.selected);
  const locked = record(data?.locked);
  if (!data || !selected || !locked) {
    store.removeItem(SESSION_KEY);
    return s;
  }
  const known = (scenario: string, branch: unknown): branch is string => typeof branch === "string" && s.branches.get(scenario)!.includes(branch);
  for (const id of s.order) {
    if (known(id, selected[id])) s.selected.set(id, selected[id]);
    const lock = locked[id];
    if (lock === undefined) continue;
    if (known(id, lock) && lockable(s, id, lock)) {
      s.locked.set(id, lock);
      continue;
    }
    clearAfter(s, id);
    break;
  }
  if (typeof data.scenario === "string" && s.order.includes(data.scenario)) s.scenario = data.scenario;
  if (serialize(s) !== raw) saveSession(s, store);
  return s;
}
