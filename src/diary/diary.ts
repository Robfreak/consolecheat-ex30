// Spiele-Tagebuch: sessions, timer, statistics, import. Pure functions, all times in epoch ms,
// calendar maths in LOCAL time via the Date(y, m, d) constructor (never "+ 86 400 000"), so a
// DST change can neither swallow nor double a day.
//
// Choices (documented in the README):
// - Durations are stored as whole minutes (1 … 1440 per session).
// - A session that runs across midnight is split proportionally across the days it touches
//   (by wall-clock milliseconds per local day; minutes are rounded with the largest-remainder
//   method so the parts always add up to the session's minutes).
// - Weeks are ISO weeks: Monday to Sunday in local time; week numbers per ISO 8601 (the week
//   with the year's first Thursday is week 1).
// - Timer: only timestamps are stored. Running: startedAt (epoch ms) plus the minutes-free
//   elapsedMs of finished segments (pause/resume). Duration = elapsedMs + (Date.now() - startedAt).
//   Nothing ticks in storage, so a reload or a hidden tab does not lose or add time.
// - A timer longer than 12 h asks "Session wirklich so lang?" before it becomes a session.

export const MOODS = [1, 2, 3, 4, 5] as const;
export type Mood = (typeof MOODS)[number];
export const MOOD_EMOJI: Record<Mood, string> = { 1: "😞", 2: "🙁", 3: "😐", 4: "🙂", 5: "😄" };

export const MIN_MINUTES = 1;
export const MAX_MINUTES = 24 * 60;
export const GAME_MAX = 80;
export const NOTE_MAX = 500;
export const MAX_SESSIONS = 5000;
export const TIMER_CONFIRM_MS = 12 * 60 * 60 * 1000;
export const MINUTE = 60_000;

export type Session = { id: string; game: string; start: number; minutes: number; mood: Mood; note: string };

export type ActiveTimer = {
  game: string;
  /** Start of the first segment, used as the session start. */
  firstStart: number;
  /** Start of the running segment, or null while paused. */
  startedAt: number | null;
  /** Milliseconds of finished segments (only changes on pause). */
  elapsedMs: number;
};

export function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return Array.from(value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").replace(/[ \t]+/g, " ").trim()).slice(0, max).join("").trim();
}

export function cleanGame(value: unknown): string {
  return cleanText(typeof value === "string" ? value.replace(/\s+/g, " ") : value, GAME_MAX);
}

export function isMood(v: unknown): v is Mood {
  return v === 1 || v === 2 || v === 3 || v === 4 || v === 5;
}

/** Validates one session (from storage, the form or an import). Returns the cleaned session or null. */
export function validSession(raw: unknown): Session | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(r.id) ? r.id : null;
  const game = cleanGame(r.game);
  const start = typeof r.start === "number" && Number.isFinite(r.start) ? Math.round(r.start) : NaN;
  const minutes = r.minutes;
  if (!id || !game || !Number.isFinite(start)) return null;
  // 2000-01-01 … 2100-01-01
  if (start < 946684800000 || start > 4102444800000) return null;
  if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < MIN_MINUTES || minutes > MAX_MINUTES) return null;
  if (!isMood(r.mood)) return null;
  const note = r.note === undefined ? "" : typeof r.note === "string" ? cleanText(r.note, NOTE_MAX) : null;
  if (note === null) return null;
  return { id, game, start, minutes, mood: r.mood, note };
}

export function newId(now = Date.now(), rnd = Math.random): string {
  return "s" + now.toString(36) + Math.floor(rnd() * 46656).toString(36).padStart(3, "0");
}

// ---- durations --------------------------------------------------------------

/** Whole minutes from milliseconds, rounded to the nearest minute. */
export function msToMinutes(ms: number): number {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.round(ms / MINUTE);
}

export function hoursMinutes(minutes: number): { h: number; m: number } {
  const m = Math.max(0, Math.round(minutes));
  return { h: Math.floor(m / 60), m: m % 60 };
}

/** "2 h 05 min", "45 min" */
export function formatMinutes(minutes: number, hUnit = "h", mUnit = "min"): string {
  const { h, m } = hoursMinutes(minutes);
  if (h === 0) return m + " " + mUnit;
  return h + " " + hUnit + " " + String(m).padStart(2, "0") + " " + mUnit;
}

/** "1:02:03" for the running timer */
export function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h + ":" + String(m).padStart(2, "0") + ":" + String(sec).padStart(2, "0");
}

/** Minutes from the form fields (hours + minutes); null if out of range. */
export function minutesFromFields(h: unknown, m: unknown): number | null {
  const hh = typeof h === "string" ? (h.trim() === "" ? 0 : Number(h)) : typeof h === "number" ? h : NaN;
  const mm = typeof m === "string" ? (m.trim() === "" ? 0 : Number(m)) : typeof m === "number" ? m : NaN;
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || mm < 0 || mm > 59) return null;
  const total = hh * 60 + mm;
  return total >= MIN_MINUTES && total <= MAX_MINUTES ? total : null;
}

// ---- timer -----------------------------------------------------------------

export function startTimer(game: string, now: number): ActiveTimer {
  return { game: cleanGame(game), firstStart: now, startedAt: now, elapsedMs: 0 };
}

/** Elapsed wall-clock time. A clock that went backwards counts as 0 for the running segment. */
export function timerElapsed(t: ActiveTimer, now: number): number {
  const running = t.startedAt === null ? 0 : Math.max(0, now - t.startedAt);
  return Math.max(0, t.elapsedMs) + running;
}

export function pauseTimer(t: ActiveTimer, now: number): ActiveTimer {
  if (t.startedAt === null) return t;
  return { ...t, startedAt: null, elapsedMs: timerElapsed(t, now) };
}

export function resumeTimer(t: ActiveTimer, now: number): ActiveTimer {
  if (t.startedAt !== null) return t;
  return { ...t, startedAt: now };
}

export function needsLongConfirm(t: ActiveTimer, now: number): boolean {
  return timerElapsed(t, now) > TIMER_CONFIRM_MS;
}

export type StopResult = { ok: true; session: Session } | { ok: false; reason: "short" | "game" };

/**
 * Turns the timer into a session. "cap" shortens a forgotten timer to 12 h; otherwise the length
 * is kept (at most 24 h, the session maximum). Under 30 seconds there is no session.
 */
export function stopTimer(t: ActiveTimer, now: number, mood: Mood, note: string, id: string, cap = false): StopResult {
  const game = cleanGame(t.game);
  if (!game) return { ok: false, reason: "game" };
  let ms = timerElapsed(t, now);
  if (cap) ms = Math.min(ms, TIMER_CONFIRM_MS);
  const minutes = Math.min(MAX_MINUTES, msToMinutes(ms));
  if (minutes < MIN_MINUTES) return { ok: false, reason: "short" };
  return { ok: true, session: { id, game, start: t.firstStart, minutes, mood, note: cleanText(note, NOTE_MAX) } };
}

export function validTimer(raw: unknown): ActiveTimer | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  if (!num(r.firstStart) || !num(r.elapsedMs) || (r.startedAt !== null && !num(r.startedAt))) return null;
  if ((r.elapsedMs as number) < 0) return null;
  return { game: cleanGame(r.game), firstStart: r.firstStart as number, startedAt: r.startedAt as number | null, elapsedMs: r.elapsedMs as number };
}

// ---- calendar (local time) ---------------------------------------------------

export function dayKey(ms: number): string {
  const d = new Date(ms);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

export function startOfDay(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Local midnight that starts the day after ms (DST-safe: built from calendar fields). */
export function nextMidnight(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
}

/** Local midnight of the Monday that starts the ISO week containing ms. */
export function startOfWeek(ms: number): number {
  const d = new Date(ms);
  const dow = (d.getDay() + 6) % 7; // Monday = 0
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow).getTime();
}

export function addDays(dayStart: number, n: number): number {
  const d = new Date(dayStart);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
}

/** The 7 local midnights Monday … Sunday of the week. */
export function weekDays(weekStart: number): number[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

/** ISO 8601 week, e.g. { year: 2026, week: 53 } */
export function isoWeek(ms: number): { year: number; week: number } {
  const d = new Date(ms);
  const thursday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7) + 3);
  const year = thursday.getFullYear();
  const firstThursday = new Date(year, 0, 4);
  const firstMonday = new Date(year, 0, 4 - ((firstThursday.getDay() + 6) % 7));
  const days = Math.round((new Date(thursday.getFullYear(), thursday.getMonth(), thursday.getDate() - 3).getTime() - firstMonday.getTime()) / 86400000);
  return { year, week: Math.floor(days / 7) + 1 };
}

export function weekLabel(ms: number): string {
  const w = isoWeek(ms);
  return w.year + "-W" + String(w.week).padStart(2, "0");
}

/**
 * Splits a session into minutes per local day, proportionally to the wall-clock time spent on
 * each day. The parts add up to session.minutes exactly (largest-remainder rounding).
 */
export function splitByDay(s: Pick<Session, "start" | "minutes">): { day: number; minutes: number }[] {
  const end = s.start + s.minutes * MINUTE;
  const parts: { day: number; ms: number }[] = [];
  let cur = s.start;
  while (cur < end) {
    const next = Math.min(end, nextMidnight(cur));
    parts.push({ day: startOfDay(cur), ms: next - cur });
    cur = next;
  }
  if (!parts.length) return [];
  const total = end - s.start;
  const exact = parts.map((p) => (p.ms / total) * s.minutes);
  const floor = exact.map(Math.floor);
  let rest = s.minutes - floor.reduce((a, b) => a + b, 0);
  const order = exact.map((v, i) => ({ i, frac: v - Math.floor(v) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const o of order) {
    if (rest <= 0) break;
    floor[o.i]++;
    rest--;
  }
  return parts.map((p, i) => ({ day: p.day, minutes: floor[i] })).filter((p) => p.minutes > 0);
}

/** Minutes per local day (key = local midnight ms). */
export function minutesByDay(sessions: readonly Session[]): Map<number, number> {
  const map = new Map<number, number>();
  for (const s of sessions) for (const p of splitByDay(s)) map.set(p.day, (map.get(p.day) ?? 0) + p.minutes);
  return map;
}

export type DayStat = { day: number; minutes: number };

/** Minutes for Monday … Sunday of the week that contains anyDay. */
export function weekStats(sessions: readonly Session[], anyDay: number): DayStat[] {
  const byDay = minutesByDay(sessions);
  return weekDays(startOfWeek(anyDay)).map((day) => ({ day, minutes: byDay.get(day) ?? 0 }));
}

export type WeekStat = { weekStart: number; label: string; minutes: number };

/** Totals for the last count weeks, oldest first, ending with the week that contains now. */
export function weeklyTotals(sessions: readonly Session[], now: number, count: number): WeekStat[] {
  const byDay = minutesByDay(sessions);
  const current = startOfWeek(now);
  const out: WeekStat[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const ws = addDays(current, -7 * i);
    let minutes = 0;
    for (const d of weekDays(ws)) minutes += byDay.get(d) ?? 0;
    out.push({ weekStart: ws, label: weekLabel(ws), minutes });
  }
  return out;
}

export type GameStat = { key: string; game: string; minutes: number; sessions: number; avgMood: number };

export function gameKey(game: string): string {
  return cleanGame(game).toLocaleLowerCase("de");
}

/** Per game: total minutes, number of sessions, average mood (1 decimal). Sorted by minutes, then name. */
export function gameStats(sessions: readonly Session[]): GameStat[] {
  const map = new Map<string, { game: string; minutes: number; sessions: number; mood: number }>();
  const sorted = sessions.slice().sort((a, b) => a.start - b.start);
  for (const s of sorted) {
    const k = gameKey(s.game);
    const e = map.get(k) ?? { game: s.game, minutes: 0, sessions: 0, mood: 0 };
    e.minutes += s.minutes;
    e.sessions += 1;
    e.mood += s.mood;
    map.set(k, e);
  }
  return [...map.entries()]
    .map(([key, e]) => ({ key, game: e.game, minutes: e.minutes, sessions: e.sessions, avgMood: Math.round((e.mood / e.sessions) * 10) / 10 }))
    .sort((a, b) => b.minutes - a.minutes || a.game.localeCompare(b.game, "de"));
}

// ---- import / export --------------------------------------------------------

export const EXPORT_SCHEMA = "consolecheat-diary";
export const EXPORT_VERSION = 1;
export const IMPORT_MAX_BYTES = 2 * 1024 * 1024;

export type ImportError = "size" | "empty" | "json" | "schema" | "version" | "shape" | "tooMany";
export type ImportPreview = {
  sessions: Session[];
  fresh: number;
  conflicts: number;
  identical: number;
  invalid: number;
};
export type ImportResult = { ok: true; preview: ImportPreview } | { ok: false; error: ImportError };

function same(a: Session, b: Session): boolean {
  return a.id === b.id && a.game === b.game && a.start === b.start && a.minutes === b.minutes && a.mood === b.mood && a.note === b.note;
}

/**
 * Parses an export file: { schema: "consolecheat-diary", version: 1, sessions: [...] } (the full
 * storage object is accepted too). Invalid sessions are skipped and counted; duplicate ids inside
 * the file keep the first one (later ones count as invalid). Never throws.
 */
export function parseImport(text: string, existing: readonly Session[], size?: number): ImportResult {
  try {
    const bytes = size ?? new TextEncoder().encode(text).length;
    if (bytes > IMPORT_MAX_BYTES) return { ok: false, error: "size" };
    const body = text.replace(/^\uFEFF/, "");
    if (!body.trim()) return { ok: false, error: "empty" };
    let data: unknown;
    try {
      data = JSON.parse(body);
    } catch {
      return { ok: false, error: "json" };
    }
    if (typeof data !== "object" || data === null || Array.isArray(data)) return { ok: false, error: "shape" };
    const d = data as Record<string, unknown>;
    if (d.schema !== EXPORT_SCHEMA) return { ok: false, error: "schema" };
    if (d.version !== EXPORT_VERSION) return { ok: false, error: "version" };
    if (!Array.isArray(d.sessions)) return { ok: false, error: "shape" };
    if (d.sessions.length > MAX_SESSIONS) return { ok: false, error: "tooMany" };
    const byId = new Map(existing.map((s) => [s.id, s]));
    const seen = new Set<string>();
    const sessions: Session[] = [];
    let invalid = 0;
    let fresh = 0;
    let conflicts = 0;
    let identical = 0;
    for (const raw of d.sessions) {
      const s = validSession(raw);
      if (!s || seen.has(s.id)) {
        invalid++;
        continue;
      }
      seen.add(s.id);
      sessions.push(s);
      const old = byId.get(s.id);
      if (!old) fresh++;
      else if (same(old, s)) identical++;
      else conflicts++;
    }
    return { ok: true, preview: { sessions, fresh, conflicts, identical, invalid } };
  } catch {
    return { ok: false, error: "shape" };
  }
}

export type ConflictRule = "keepLocal" | "useImported";

/** Merge by id. New ids are added; for conflicting ids the rule decides. Result sorted newest first. */
export function mergeSessions(existing: readonly Session[], imported: readonly Session[], rule: ConflictRule = "keepLocal"): Session[] {
  const map = new Map(existing.map((s) => [s.id, s]));
  for (const s of imported) {
    if (!map.has(s.id) || rule === "useImported") map.set(s.id, s);
  }
  return sortSessions([...map.values()]).slice(0, MAX_SESSIONS);
}

export function replaceSessions(imported: readonly Session[]): Session[] {
  return sortSessions(imported.slice()).slice(0, MAX_SESSIONS);
}

export function sortSessions(list: Session[]): Session[] {
  return list.sort((a, b) => b.start - a.start || a.id.localeCompare(b.id));
}

export function exportJson(sessions: readonly Session[], now: number): string {
  return JSON.stringify({ schema: EXPORT_SCHEMA, version: EXPORT_VERSION, exportedAt: new Date(now).toISOString(), sessions }, null, 2) + "\n";
}

// ---- form helpers -------------------------------------------------------------

/** "YYYY-MM-DDTHH:MM" (datetime-local) to epoch ms in local time; null if invalid. */
export function parseLocalDateTime(value: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const date = new Date(y, mo - 1, d, h, mi);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return date.getTime();
}

export function toLocalDateTime(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes());
}
