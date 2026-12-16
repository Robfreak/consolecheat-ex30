// Own localStorage key: consolecheat-diary-v1.
import { MAX_SESSIONS, sortSessions, validSession, validTimer, type ActiveTimer, type Session } from "./diary.ts";

export const STORE_KEY = "consolecheat-diary-v1";
export const STORE_SCHEMA = "consolecheat-diary";
export const STORE_VERSION = 1;
export const LANG_KEY = "consolecheat-lang";
export const THEME_KEY = "consolecheat-theme";

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type Settings = { weeks: 4 | 8 | 12 };
export type StoreState = { sessions: Session[]; settings: Settings; activeTimer: ActiveTimer | null };
export type LoadStatus = "ok" | "empty" | "corrupt" | "blocked";

export function emptyState(): StoreState {
  return { sessions: [], settings: { weeks: 8 }, activeTimer: null };
}

export function parseState(raw: string): { state: StoreState; skipped: number } | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;
  if (d.schema !== STORE_SCHEMA || d.version !== STORE_VERSION) return null;
  const out = emptyState();
  let skipped = 0;
  const ids = new Set<string>();
  if (Array.isArray(d.sessions)) {
    for (const raw of d.sessions) {
      const s = validSession(raw);
      if (!s || ids.has(s.id)) {
        skipped++;
        continue;
      }
      ids.add(s.id);
      out.sessions.push(s);
      if (out.sessions.length >= MAX_SESSIONS) break;
    }
  }
  sortSessions(out.sessions);
  const set = d.settings as Record<string, unknown> | undefined;
  const w = set && typeof set === "object" ? set.weeks : undefined;
  out.settings.weeks = w === 4 || w === 12 ? w : 8;
  out.activeTimer = d.activeTimer ? validTimer(d.activeTimer) : null;
  return { state: out, skipped };
}

export function serializeState(state: StoreState): string {
  return JSON.stringify({ schema: STORE_SCHEMA, version: STORE_VERSION, sessions: state.sessions, settings: state.settings, activeTimer: state.activeTimer });
}

export function loadState(storage: Pick<Storage, "getItem"> | null): { state: StoreState; status: LoadStatus; skipped: number } {
  if (!storage) return { state: emptyState(), status: "blocked", skipped: 0 };
  let raw: string | null;
  try {
    raw = storage.getItem(STORE_KEY);
  } catch {
    return { state: emptyState(), status: "blocked", skipped: 0 };
  }
  if (raw === null) return { state: emptyState(), status: "empty", skipped: 0 };
  const parsed = parseState(raw);
  return parsed ? { state: parsed.state, status: "ok", skipped: parsed.skipped } : { state: emptyState(), status: "corrupt", skipped: 0 };
}

export function saveState(storage: Pick<Storage, "setItem"> | null, state: StoreState): boolean {
  if (!storage) return false;
  try {
    storage.setItem(STORE_KEY, serializeState(state));
    return true;
  } catch {
    return false;
  }
}

/** Removes only consolecheat-diary-v1. */
export function resetStore(storage: Pick<Storage, "removeItem">): boolean {
  try {
    storage.removeItem(STORE_KEY);
    return true;
  } catch {
    return false;
  }
}
