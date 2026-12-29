import { decodeLink, encodeLink } from "./link.ts";
import type { SeriesState } from "./scenario.ts";
import { SHOWCASE_SERIES } from "./showcase.ts";

export interface Session {
  series: SeriesState;
  line: string | null;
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

export const SESSION_KEY = "wargraph.session.v2";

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

export function openSession(series = SHOWCASE_SERIES, line: string | null = null): Session {
  return { series, line };
}

export function saveSession(session: Session, store: SessionStore) {
  store.setItem(SESSION_KEY, encodeLink(session.series, { line: session.line }));
}

export function restoreSession(store: SessionStore): Session {
  const raw = store.getItem(SESSION_KEY);
  if (raw === null) return openSession();
  const restored = decodeLink(raw);
  if (restored.ok) return openSession(restored.series, restored.line);
  store.removeItem(SESSION_KEY);
  return openSession();
}

export function restoreBrowserSession(browser: GuardedStore, tab: SessionStore): Session {
  const legacy = tab.getItem(SESSION_KEY);
  if (!legacy) return restoreSession(browser);
  const saved = browser.getItem(SESSION_KEY);
  const draft = decodeLink(legacy);
  if (draft.ok && (saved === null || !decodeLink(saved).ok)) {
    browser.setItem(SESSION_KEY, legacy);
    if (!browser.failure) tab.removeItem(SESSION_KEY);
    return openSession(draft.series, draft.line);
  }
  tab.removeItem(SESSION_KEY);
  return restoreSession(browser);
}

export function resetSession(session: Session, store: GuardedStore): StorageFailure | null {
  Object.assign(session, openSession());
  store.removeItem(SESSION_KEY);
  return store.failure;
}
