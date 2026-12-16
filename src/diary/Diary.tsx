import { useEffect, useMemo, useRef, useState } from "react";
import { HBarChart, VBarChart } from "./charts.tsx";
import {
  MAX_MINUTES,
  MOOD_EMOJI,
  MOODS,
  NOTE_MAX,
  GAME_MAX,
  addDays,
  cleanGame,
  cleanText,
  exportJson,
  formatClock,
  formatMinutes,
  gameStats,
  hoursMinutes,
  isoWeek,
  mergeSessions,
  minutesFromFields,
  needsLongConfirm,
  newId,
  parseImport,
  parseLocalDateTime,
  pauseTimer,
  replaceSessions,
  resumeTimer,
  sortSessions,
  startOfWeek,
  startTimer,
  stopTimer,
  timerElapsed,
  toLocalDateTime,
  weekStats,
  weeklyTotals,
  type ConflictRule,
  type ImportPreview,
  type Mood,
  type Session,
} from "./diary.ts";
import { fill, type Copy } from "./messages.ts";
import { readMerkliste, suggestions } from "./merkliste.ts";
import { loadState, saveState, type StoreState } from "./storage.ts";

function store(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function dateText(ms: number, lang: string, withTime = true): string {
  const opts: Intl.DateTimeFormatOptions = withTime
    ? { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }
    : { day: "2-digit", month: "2-digit" };
  return new Date(ms).toLocaleString(lang === "de" ? "de-DE" : "en-GB", opts);
}

function short(minutes: number): string {
  const { h, m } = hoursMinutes(minutes);
  return h + ":" + String(m).padStart(2, "0");
}

type FormState = { id: string | null; game: string; start: string; hours: string; minutes: string; mood: Mood; note: string };

function emptyForm(now: number): FormState {
  return { id: null, game: "", start: toLocalDateTime(now), hours: "1", minutes: "0", mood: 3, note: "" };
}

function MoodPicker({ name, value, onChange, text }: { name: string; value: Mood; onChange: (m: Mood) => void; text: Copy }) {
  return (
    <fieldset className="mood-group">
      <legend className="mb-1 w-full text-sm font-medium text-fg">{text.fieldMood}</legend>
      {MOODS.map((m) => (
        <label key={m} className="mood-option">
          <input type="radio" name={name} value={m} checked={value === m} onChange={() => onChange(m)} data-testid={name + "-" + m} />
          <span>
            <span aria-hidden="true">{MOOD_EMOJI[m]}</span>
            {m} · {text.moods[m]}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export function Diary({ text, lang, generation }: { text: Copy; lang: string; generation: number }) {
  // Only user changes are saved (dirty), never the load itself, so a corrupt entry stays until a real change.
  const dirty = useRef(false);
  const [state, setStateRaw] = useState<StoreState>(() => loadState(store()).state);
  const setState = (update: (s: StoreState) => StoreState) => {
    dirty.current = true;
    setStateRaw(update);
  };
  const [loadNote, setLoadNote] = useState<string>("");
  const [notice, setNotice] = useState<string>("");
  const [now, setNow] = useState<number>(() => Date.now());
  const [merk, setMerk] = useState<string[] | null>(null);
  const [timerGame, setTimerGame] = useState<string>("");
  const [finishing, setFinishing] = useState<{ mood: Mood; note: string } | null>(null);
  const [discardAsk, setDiscardAsk] = useState(false);
  const [form, setForm] = useState<FormState>(() => emptyForm(Date.now()));
  const [formError, setFormError] = useState<string>("");
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [visible, setVisible] = useState(30);
  const [weekAnchor, setWeekAnchor] = useState<number>(() => Date.now());
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [importError, setImportError] = useState<string>("");
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const [rule, setRule] = useState<ConflictRule>("keepLocal");
  const fileRef = useRef<HTMLInputElement>(null);

  // (Re)load on mount and after the Datenschutz reset.
  useEffect(() => {
    const res = loadState(store());
    dirty.current = false;
    setStateRaw(res.state);
    setTimerGame(res.state.activeTimer?.game ?? "");
    setFinishing(null);
    setLoadNote(
      res.status === "corrupt" ? text.storageCorrupt : res.status === "blocked" ? text.storageBlocked : res.skipped ? fill(text.storageSkipped, { n: res.skipped }) : "",
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generation]);

  // Save after every change (not the initial load, so a corrupt entry is only replaced by a real change).
  useEffect(() => {
    if (!dirty.current) return;
    if (!saveState(store(), state)) setNotice(text.saveFailed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // Merkliste: read only, on load and when the tab gets focus again.
  useEffect(() => {
    const read = () => {
      const r = readMerkliste(store());
      setMerk(r.ok ? r.names : null);
    };
    read();
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, []);

  // Clock: wall time; re-sync when the tab becomes visible again.
  const running = state.activeTimer?.startedAt != null;
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const onVis = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVis);
    const id = running ? window.setInterval(tick, 1000) : undefined;
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      if (id !== undefined) window.clearInterval(id);
    };
  }, [running]);

  const diaryGames = useMemo(() => {
    const seen: string[] = [];
    for (const s of state.sessions) seen.push(s.game);
    return seen;
  }, [state.sessions]);
  const options = useMemo(() => suggestions(merk ?? [], diaryGames).slice(0, 300), [merk, diaryGames]);
  const units = text.units;
  const fmt = (m: number) => formatMinutes(m, units.h, units.m);

  function announce(msg: string) {
    setNotice(msg);
  }

  // ---- timer actions ----
  const timer = state.activeTimer;
  const elapsed = timer ? timerElapsed(timer, now) : 0;

  function start() {
    const game = cleanGame(timerGame);
    if (!game) {
      announce(text.timerNeedGame);
      return;
    }
    const t = Date.now();
    setNow(t);
    setState((s) => ({ ...s, activeTimer: startTimer(game, t) }));
  }

  function pause() {
    const t = Date.now();
    setNow(t);
    setState((s) => (s.activeTimer ? { ...s, activeTimer: pauseTimer(s.activeTimer, t) } : s));
  }

  function resume() {
    const t = Date.now();
    setNow(t);
    setState((s) => (s.activeTimer ? { ...s, activeTimer: resumeTimer(s.activeTimer, t) } : s));
  }

  function stop() {
    pause();
    setFinishing({ mood: 3, note: "" });
  }

  function finish(cap: boolean) {
    if (!timer || !finishing) return;
    const t = Date.now();
    const res = stopTimer({ ...timer, game: cleanGame(timerGame) || timer.game }, t, finishing.mood, finishing.note, newId(t), cap);
    if (!res.ok) {
      announce(res.reason === "short" ? text.finishShort : text.timerNeedGame);
      setFinishing(null);
      return;
    }
    setState((s) => ({ ...s, activeTimer: null, sessions: sortSessions([res.session, ...s.sessions]) }));
    setFinishing(null);
    announce(fill(text.added, { game: res.session.game, dur: fmt(res.session.minutes) }));
  }

  function discard() {
    setState((s) => ({ ...s, activeTimer: null }));
    setDiscardAsk(false);
    setFinishing(null);
  }

  // ---- form ----
  function submit(e: { preventDefault: () => void }) {
    e.preventDefault();
    const game = cleanGame(form.game);
    if (!game) return setFormError(text.errGame);
    const start = parseLocalDateTime(form.start);
    if (start === null) return setFormError(text.errStart);
    const minutes = minutesFromFields(form.hours, form.minutes);
    if (minutes === null) return setFormError(text.errDuration);
    const session: Session = { id: form.id ?? newId(), game, start, minutes, mood: form.mood, note: cleanText(form.note, NOTE_MAX) };
    setState((s) => ({ ...s, sessions: sortSessions([session, ...s.sessions.filter((x) => x.id !== session.id)]) }));
    announce(form.id ? text.updated : fill(text.added, { game, dur: fmt(minutes) }));
    setForm(emptyForm(Date.now()));
    setFormError("");
  }

  function editSession(s: Session) {
    const { h, m } = hoursMinutes(s.minutes);
    setForm({ id: s.id, game: s.game, start: toLocalDateTime(s.start), hours: String(h), minutes: String(m), mood: s.mood, note: s.note });
    setFormError("");
    requestAnimationFrame(() => document.getElementById("form-game")?.focus());
  }

  function removeSession(id: string) {
    setState((s) => ({ ...s, sessions: s.sessions.filter((x) => x.id !== id) }));
    setRemoveId(null);
    if (form.id === id) setForm(emptyForm(Date.now()));
    announce(text.removed);
  }

  // ---- stats ----
  const week = useMemo(() => weekStats(state.sessions, weekAnchor), [state.sessions, weekAnchor]);
  const weekTotal = week.reduce((a, b) => a + b.minutes, 0);
  const weekInfo = isoWeek(week[0].day);
  const weeks = useMemo(() => weeklyTotals(state.sessions, now, state.settings.weeks), [state.sessions, now, state.settings.weeks]);
  const games = useMemo(() => gameStats(state.sessions), [state.sessions]);
  const total = state.sessions.reduce((a, b) => a + b.minutes, 0);
  const isThisWeek = startOfWeek(weekAnchor) === startOfWeek(now);

  // ---- import / export ----
  function doExport() {
    const blob = new Blob([exportJson(state.sessions, Date.now())], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "spiele-tagebuch-" + toLocalDateTime(Date.now()).slice(0, 10) + ".json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce(fill(text.exported, { n: state.sessions.length }));
  }

  async function onFile(file: File | undefined) {
    setPreview(null);
    setImportError("");
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) return setImportError(text.importErrors.size);
    let body = "";
    try {
      body = await file.text();
    } catch {
      return setImportError(text.importErrors.read);
    }
    const res = parseImport(body, state.sessions, file.size);
    if (!res.ok) return setImportError(text.importErrors[res.error]);
    setPreview(res.preview);
  }

  function applyImport() {
    if (!preview) return;
    if (!preview.sessions.length) {
      setImportError(text.importNothing);
      return;
    }
    const next = mode === "replace" ? replaceSessions(preview.sessions) : mergeSessions(state.sessions, preview.sessions, rule);
    setState((s) => ({ ...s, sessions: next }));
    setPreview(null);
    if (fileRef.current) fileRef.current.value = "";
    announce(fill(text.importDone, { n: next.length }));
  }

  const longRun = timer ? needsLongConfirm(timer, now) : false;
  const h2 = "font-display text-xl font-semibold tracking-tight";

  return (
    <div className="flex flex-col gap-8" data-testid="diary">
      <p className="sr-only" aria-live="polite" data-testid="live">
        {notice}
      </p>
      {loadNote ? (
        <p className="notice-warn text-sm" role="status" data-testid="load-note">
          {loadNote}
        </p>
      ) : null}
      {notice ? (
        <p className="text-sm text-muted" data-testid="notice">
          {notice}
        </p>
      ) : null}
      <datalist id="diary-games">
        {options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>

      <section className="panel rounded-xl px-4 py-5" aria-labelledby="timer-heading" data-testid="timer">
        <h2 id="timer-heading" className={h2}>
          {text.timerHeading}
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <label className="flex flex-col gap-1 text-sm font-medium">
            {text.timerGame}
            <input
              className="field"
              list="diary-games"
              maxLength={GAME_MAX}
              value={timerGame}
              data-testid="timer-game"
              onChange={(e) => {
                setTimerGame(e.target.value);
                if (timer) setState((s) => (s.activeTimer ? { ...s, activeTimer: { ...s.activeTimer, game: cleanGame(e.target.value) } } : s));
              }}
            />
          </label>
          <p className="clock" data-testid="clock" aria-hidden="true">
            {formatClock(elapsed)}
          </p>
        </div>
        <p className="mt-2 text-sm text-muted" data-testid="timer-status">
          {!timer ? text.timerIdle : timer.startedAt === null ? text.timerPaused + " · " + formatClock(elapsed) : fill(text.timerRunning, { time: dateText(timer.firstStart, lang) })}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {!timer ? (
            <button type="button" className="btn btn-primary" onClick={start} data-testid="timer-start">
              {text.timerStart}
            </button>
          ) : (
            <>
              {timer.startedAt !== null ? (
                <button type="button" className="btn btn-ghost" onClick={pause} data-testid="timer-pause">
                  {text.timerPause}
                </button>
              ) : (
                <button type="button" className="btn btn-ghost" onClick={resume} data-testid="timer-resume" disabled={!!finishing}>
                  {text.timerResume}
                </button>
              )}
              <button type="button" className="btn btn-primary" onClick={stop} data-testid="timer-stop" disabled={!!finishing}>
                {text.timerStop}
              </button>
              <button type="button" className="btn btn-bad" onClick={() => setDiscardAsk(true)} data-testid="timer-discard">
                {text.timerDiscard}
              </button>
            </>
          )}
        </div>
        <p className="mt-2 text-xs text-subtle">{text.timerHint}</p>
        {discardAsk && timer ? (
          <div role="alertdialog" aria-labelledby="discard-ask" className="panel mt-3 flex flex-col gap-3 rounded-xl px-4 py-4">
            <p id="discard-ask">{text.timerDiscardAsk}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-bad" onClick={discard} data-testid="discard-yes">
                {text.timerDiscardYes}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setDiscardAsk(false)}>
                {text.cancel}
              </button>
            </div>
          </div>
        ) : null}
        {finishing && timer ? (
          <div role="dialog" aria-labelledby="finish-heading" className="panel mt-4 flex flex-col gap-3 rounded-xl px-4 py-4" data-testid="finish">
            <h3 id="finish-heading" className="font-semibold">
              {text.finishHeading}: {cleanGame(timerGame) || timer.game} · {fmt(Math.min(MAX_MINUTES, Math.round(elapsed / 60000)))}
            </h3>
            <MoodPicker name="finish-mood" value={finishing.mood} onChange={(mood) => setFinishing({ ...finishing, mood })} text={text} />
            <label className="flex flex-col gap-1 text-sm font-medium">
              {text.fieldNote}
              <textarea className="field" maxLength={NOTE_MAX} value={finishing.note} onChange={(e) => setFinishing({ ...finishing, note: e.target.value })} data-testid="finish-note" />
            </label>
            {longRun ? (
              <div role="alert" className="flex flex-col gap-2" data-testid="long-confirm">
                <p className="notice-warn font-semibold">{fill(text.longAsk, { time: formatClock(elapsed) })}</p>
                {elapsed > MAX_MINUTES * 60000 ? <p className="text-sm text-muted">{text.longMax}</p> : null}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn btn-primary" onClick={() => finish(true)} data-testid="long-cap">
                    {text.longCap}
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={() => finish(false)} data-testid="long-keep">
                    {fill(text.longKeep, { time: fmt(Math.min(MAX_MINUTES, Math.round(elapsed / 60000))) })}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-primary" onClick={() => finish(false)} data-testid="finish-save">
                  {text.finishSave}
                </button>
              </div>
            )}
            <div>
              <button type="button" className="btn btn-ghost" onClick={() => setFinishing(null)} data-testid="finish-back">
                {text.finishBack}
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <section className="panel rounded-xl px-4 py-5" aria-labelledby="form-heading">
        <h2 id="form-heading" className={h2}>
          {form.id ? text.formEdit : text.formAdd}
        </h2>
        <form className="mt-3 grid gap-3" onSubmit={submit} noValidate data-testid="form">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm font-medium">
              {text.fieldGame}
              <input id="form-game" className="field" list="diary-games" maxLength={GAME_MAX} value={form.game} onChange={(e) => setForm({ ...form, game: e.target.value })} data-testid="form-game" aria-describedby="game-hint" />
              <span id="game-hint" className="text-xs font-normal text-subtle" data-testid="game-hint">
                {merk ? text.gameHintMerkliste : text.gameHintFree}
              </span>
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {text.fieldStart}
              <input type="datetime-local" className="field" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} data-testid="form-start" />
            </label>
          </div>
          <fieldset className="grid grid-cols-2 gap-3 sm:max-w-sm">
            <legend className="mb-1 text-sm font-medium">{text.fieldDuration}</legend>
            <label className="flex flex-col gap-1 text-sm">
              {text.fieldHours}
              <input type="number" inputMode="numeric" min={0} max={24} className="field" value={form.hours} onChange={(e) => setForm({ ...form, hours: e.target.value })} data-testid="form-hours" />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {text.fieldMinutes}
              <input type="number" inputMode="numeric" min={0} max={59} className="field" value={form.minutes} onChange={(e) => setForm({ ...form, minutes: e.target.value })} data-testid="form-minutes" />
            </label>
          </fieldset>
          <MoodPicker name="form-mood" value={form.mood} onChange={(mood) => setForm({ ...form, mood })} text={text} />
          <label className="flex flex-col gap-1 text-sm font-medium">
            {text.fieldNote}
            <textarea className="field" maxLength={NOTE_MAX} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} data-testid="form-note" />
          </label>
          {formError ? (
            <p className="notice-bad text-sm" role="alert" data-testid="form-error">
              {formError}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn btn-primary" data-testid="form-save">
              {text.save}
            </button>
            {form.id ? (
              <button type="button" className="btn btn-ghost" onClick={() => setForm(emptyForm(Date.now()))}>
                {text.cancel}
              </button>
            ) : null}
          </div>
        </form>
      </section>

      <section aria-labelledby="list-heading">
        <h2 id="list-heading" className={h2}>
          {text.listHeading}
        </h2>
        {state.sessions.length === 0 ? (
          <p className="mt-2 text-muted" data-testid="list-empty">
            {text.listEmpty}
          </p>
        ) : (
          <>
            <p className="mt-1 text-sm text-muted" data-testid="list-count">
              {fill(text.listCount, { n: state.sessions.length, dur: fmt(total) })}
            </p>
            <ul className="mt-3 flex flex-col gap-2" data-testid="list">
              {state.sessions.slice(0, visible).map((s) => (
                <li key={s.id} className="session-item" data-testid="session">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-semibold text-fg">{s.game}</p>
                    <p className="text-sm text-muted">
                      {dateText(s.start, lang)} · {fmt(s.minutes)}
                    </p>
                  </div>
                  <p className="mt-1 text-sm">
                    <span aria-hidden="true">{MOOD_EMOJI[s.mood]}</span> {text.fieldMood}: {s.mood}/5 · {text.moods[s.mood]}
                  </p>
                  {s.note ? <p className="mt-1 whitespace-pre-line text-sm text-muted">{s.note}</p> : null}
                  {removeId === s.id ? (
                    <div role="alertdialog" aria-labelledby={"rm-" + s.id} className="mt-2 flex flex-col gap-2">
                      <p id={"rm-" + s.id}>{fill(text.removeAsk, { game: s.game, date: dateText(s.start, lang) })}</p>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className="btn btn-bad" onClick={() => removeSession(s.id)} data-testid="remove-yes">
                          {text.removeYes}
                        </button>
                        <button type="button" className="btn btn-ghost" onClick={() => setRemoveId(null)} data-testid="remove-no">
                          {text.cancel}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" className="btn btn-ghost" onClick={() => editSession(s)} data-testid="edit" aria-label={text.edit + ": " + s.game + ", " + dateText(s.start, lang)}>
                        {text.edit}
                      </button>
                      <button type="button" className="btn btn-bad" onClick={() => setRemoveId(s.id)} data-testid="remove" aria-label={text.remove + ": " + s.game + ", " + dateText(s.start, lang)}>
                        {text.remove}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {state.sessions.length > visible ? (
              <button type="button" className="btn btn-ghost mt-3" onClick={() => setVisible((v) => v + 30)}>
                {text.showMore}
              </button>
            ) : null}
          </>
        )}
      </section>

      <section aria-labelledby="stats-heading" data-testid="stats">
        <h2 id="stats-heading" className={h2}>
          {text.statsHeading}
        </h2>
        <p className="mt-1 text-sm text-subtle">{text.splitNote}</p>
        <div className="mt-4 grid gap-6 lg:grid-cols-2">
          <div className="panel rounded-xl px-4 py-4">
            <h3 className="font-semibold">{text.weekHeading}</h3>
            <p className="mt-1 text-sm text-muted" data-testid="week-title">
              {fill(text.weekTitle, { week: weekInfo.week, year: weekInfo.year, from: dateText(week[0].day, lang, false), to: dateText(week[6].day, lang, false), dur: fmt(weekTotal) })}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="chip" onClick={() => setWeekAnchor(addDays(startOfWeek(weekAnchor), -7))} data-testid="week-prev">
                {text.weekPrev}
              </button>
              <button type="button" className="chip" onClick={() => setWeekAnchor(Date.now())} aria-current={isThisWeek ? "true" : undefined}>
                {text.weekNow}
              </button>
              <button type="button" className="chip" onClick={() => setWeekAnchor(addDays(startOfWeek(weekAnchor), 7))} data-testid="week-next">
                {text.weekNext}
              </button>
            </div>
            <div className="mt-3">
              <VBarChart id="chart-week" title={text.weekHeading} bars={week.map((d, i) => ({ label: text.days[i], value: d.minutes, display: short(d.minutes) }))} />
            </div>
            <div className="table-scroll mt-3">
              <table className="data-table" data-testid="table-week">
                <caption className="sr-only">{text.weekHeading}</caption>
                <thead>
                  <tr>
                    <th scope="col">{text.colDay}</th>
                    <th scope="col" className="num">
                      {text.colTime}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {week.map((d, i) => (
                    <tr key={d.day}>
                      <th scope="row">
                        {text.days[i]} {dateText(d.day, lang, false)}
                      </th>
                      <td className="num">{fmt(d.minutes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="panel rounded-xl px-4 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">{text.weeksHeading}</h3>
              <label className="flex items-center gap-2 text-sm">
                {text.weeksCount}
                <select
                  className="field w-20"
                  value={state.settings.weeks}
                  data-testid="weeks-count"
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    const weeks = v === 4 || v === 12 ? v : 8;
                    setState((s) => ({ ...s, settings: { ...s.settings, weeks } }));
                  }}
                >
                  <option value={4}>4</option>
                  <option value={8}>8</option>
                  <option value={12}>12</option>
                </select>
              </label>
            </div>
            <div className="mt-3">
              <VBarChart id="chart-weeks" title={text.weeksHeading} bars={weeks.map((w) => ({ label: "W" + w.label.slice(-2), value: w.minutes, display: short(w.minutes) }))} />
            </div>
            <div className="table-scroll mt-3">
              <table className="data-table" data-testid="table-weeks">
                <caption className="sr-only">{text.weeksHeading}</caption>
                <thead>
                  <tr>
                    <th scope="col">{text.colWeek}</th>
                    <th scope="col" className="num">
                      {text.colTime}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {weeks.map((w) => (
                    <tr key={w.weekStart}>
                      <th scope="row">
                        {w.label} ({dateText(w.weekStart, lang, false)})
                      </th>
                      <td className="num">{fmt(w.minutes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="panel rounded-xl px-4 py-4 lg:col-span-2">
            <h3 className="font-semibold">{text.gamesHeading}</h3>
            {games.length === 0 ? (
              <p className="mt-2 text-muted">{text.gamesEmpty}</p>
            ) : (
              <>
                <div className="mt-3">
                  <HBarChart id="chart-games" title={text.gamesHeading} bars={games.slice(0, 10).map((g) => ({ label: g.game, value: g.minutes, display: short(g.minutes) }))} />
                </div>
                <div className="table-scroll mt-3">
                  <table className="data-table" data-testid="table-games">
                    <caption className="sr-only">{text.gamesHeading}</caption>
                    <thead>
                      <tr>
                        <th scope="col">{text.colGame}</th>
                        <th scope="col" className="num">
                          {text.colTime}
                        </th>
                        <th scope="col" className="num">
                          {text.colSessions}
                        </th>
                        <th scope="col" className="num">
                          {text.colMood}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {games.map((g) => (
                        <tr key={g.key}>
                          <th scope="row">{g.game}</th>
                          <td className="num">{fmt(g.minutes)}</td>
                          <td className="num">{g.sessions}</td>
                          <td className="num">{g.avgMood.toLocaleString(lang === "de" ? "de-DE" : "en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      <section className="panel rounded-xl px-4 py-5" aria-labelledby="io-heading">
        <h2 id="io-heading" className={h2}>
          {text.ioHeading}
        </h2>
        <div className="mt-3 flex flex-col gap-3">
          <div>
            <button type="button" className="btn btn-ghost" onClick={doExport} data-testid="export">
              {text.exportBtn}
            </button>
          </div>
          <label className="flex flex-col gap-1 text-sm font-medium">
            {text.importLabel}
            <input ref={fileRef} type="file" accept="application/json,.json" className="text-sm" onChange={(e) => void onFile(e.target.files?.[0])} data-testid="import-file" />
          </label>
          {importError ? (
            <p className="notice-bad text-sm" role="alert" data-testid="import-error">
              {importError}
            </p>
          ) : null}
          {preview ? (
            <div className="flex flex-col gap-2" data-testid="import-preview">
              <p className="font-semibold" role="status" data-testid="import-summary">
                {fill(text.importPreview, { fresh: preview.fresh, conflicts: preview.conflicts, identical: preview.identical, invalid: preview.invalid })}
              </p>
              <fieldset className="flex flex-col gap-1">
                <legend className="sr-only">{text.importApply}</legend>
                <label className="flex items-center gap-2">
                  <input type="radio" name="import-mode" checked={mode === "merge"} onChange={() => setMode("merge")} data-testid="import-merge" />
                  {text.importMerge}
                </label>
                {mode === "merge" && preview.conflicts > 0 ? (
                  <div className="ml-6 flex flex-col gap-1">
                    <label className="flex items-center gap-2">
                      <input type="radio" name="import-rule" checked={rule === "keepLocal"} onChange={() => setRule("keepLocal")} data-testid="rule-local" />
                      {text.importKeepLocal}
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="radio" name="import-rule" checked={rule === "useImported"} onChange={() => setRule("useImported")} data-testid="rule-imported" />
                      {text.importUseImported}
                    </label>
                  </div>
                ) : null}
                <label className="flex items-center gap-2">
                  <input type="radio" name="import-mode" checked={mode === "replace"} onChange={() => setMode("replace")} data-testid="import-replace" />
                  {text.importReplace}
                </label>
              </fieldset>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-primary" onClick={applyImport} data-testid="import-apply">
                  {text.importApply}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setPreview(null);
                    if (fileRef.current) fileRef.current.value = "";
                  }}
                >
                  {text.cancel}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
