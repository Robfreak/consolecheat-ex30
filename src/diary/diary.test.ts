import assert from "node:assert/strict";
import test from "node:test";
// Calendar maths is local time. Pin a zone with DST so the DST tests really cross a change.
process.env.TZ = "Europe/Berlin";
import {
  MAX_MINUTES,
  TIMER_CONFIRM_MS,
  addDays,
  dayKey,
  formatClock,
  formatMinutes,
  gameStats,
  isoWeek,
  minutesByDay,
  minutesFromFields,
  msToMinutes,
  needsLongConfirm,
  parseLocalDateTime,
  pauseTimer,
  resumeTimer,
  splitByDay,
  startOfWeek,
  startTimer,
  stopTimer,
  timerElapsed,
  toLocalDateTime,
  validSession,
  validTimer,
  weekDays,
  weekLabel,
  weekStats,
  weeklyTotals,
  type Session,
} from "./diary.ts";

const at = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const S = (id: string, game: string, start: number, minutes: number, mood: 1 | 2 | 3 | 4 | 5 = 3): Session => ({ id, game, start, minutes, mood, note: "" });

test("the zone really has DST (sanity for the DST tests)", () => {
  assert.notEqual(new Date(2026, 0, 15).getTimezoneOffset(), new Date(2026, 6, 15).getTimezoneOffset());
});

test("durations: rounding to whole minutes, form fields and formatting", () => {
  assert.equal(msToMinutes(0), 0);
  assert.equal(msToMinutes(29_999), 0);
  assert.equal(msToMinutes(30_000), 1);
  assert.equal(msToMinutes(89_999), 1);
  assert.equal(msToMinutes(90_000), 2);
  assert.equal(msToMinutes(-5), 0);
  assert.equal(msToMinutes(NaN), 0);
  assert.equal(minutesFromFields("1", "30"), 90);
  assert.equal(minutesFromFields("", "45"), 45);
  assert.equal(minutesFromFields("24", "0"), MAX_MINUTES);
  assert.equal(minutesFromFields("24", "1"), null);
  assert.equal(minutesFromFields("0", "0"), null);
  assert.equal(minutesFromFields("1", "60"), null);
  assert.equal(minutesFromFields("1.5", "0"), null);
  assert.equal(minutesFromFields("-1", "0"), null);
  assert.equal(minutesFromFields("abc", "0"), null);
  assert.equal(formatMinutes(45), "45 min");
  assert.equal(formatMinutes(125), "2 h 05 min");
  assert.equal(formatMinutes(125, "Std.", "Min."), "2 Std. 05 Min.");
  assert.equal(formatClock(3_723_000), "1:02:03");
  assert.equal(formatClock(-1), "0:00:00");
});

test("timer: wall clock from startedAt, pause/resume, survives a reload (JSON round trip)", () => {
  const t0 = at(2026, 5, 1, 20, 0);
  let t = startTimer("  Hades  ", t0);
  assert.deepEqual(t, { game: "Hades", firstStart: t0, startedAt: t0, elapsedMs: 0 });
  assert.equal(timerElapsed(t, t0 + 10 * 60_000), 600_000);
  // A hidden tab or a throttled interval does not matter: only now - startedAt counts.
  assert.equal(timerElapsed(t, t0 + 3 * 3_600_000), 3 * 3_600_000);
  t = pauseTimer(t, t0 + 20 * 60_000);
  assert.equal(t.startedAt, null);
  assert.equal(t.elapsedMs, 20 * 60_000);
  assert.equal(timerElapsed(t, t0 + 99 * 60_000), 20 * 60_000, "paused time does not count");
  assert.equal(pauseTimer(t, t0 + 50 * 60_000), t, "pause twice is a no-op");
  t = resumeTimer(t, t0 + 30 * 60_000);
  assert.equal(resumeTimer(t, t0 + 31 * 60_000), t, "resume twice is a no-op");
  const reloaded = validTimer(JSON.parse(JSON.stringify(t)));
  assert.ok(reloaded);
  assert.equal(timerElapsed(reloaded, t0 + 40 * 60_000), 30 * 60_000);
  // A clock that jumps backwards never gives negative time.
  assert.equal(timerElapsed(reloaded, t0), 20 * 60_000);
  const res = stopTimer(reloaded, t0 + 40 * 60_000, 4, " gut ", "abc");
  assert.ok(res.ok);
  if (res.ok) assert.deepEqual(res.session, { id: "abc", game: "Hades", start: t0, minutes: 30, mood: 4, note: "gut" });
});

test("timer: under 30 s gives no session, no game gives no session, broken stored timers are dropped", () => {
  const t0 = at(2026, 5, 1, 20, 0);
  assert.deepEqual(stopTimer(startTimer("X", t0), t0 + 29_000, 3, "", "a"), { ok: false, reason: "short" });
  assert.deepEqual(stopTimer(startTimer("   ", t0), t0 + 600_000, 3, "", "a"), { ok: false, reason: "game" });
  assert.equal(validTimer(null), null);
  assert.equal(validTimer({ firstStart: "x", startedAt: 1, elapsedMs: 0 }), null);
  assert.equal(validTimer({ firstStart: 1, startedAt: 1, elapsedMs: -1 }), null);
  assert.equal(validTimer({ firstStart: 1, startedAt: "1", elapsedMs: 0 }), null);
  assert.deepEqual(validTimer({ game: "A", firstStart: 1, startedAt: null, elapsedMs: 5 }), { game: "A", firstStart: 1, startedAt: null, elapsedMs: 5 });
});

test("timer: 12 h cap asks first; keep or shorten; never above 24 h", () => {
  const t0 = at(2026, 5, 1, 20, 0);
  const t = startTimer("Elden Ring", t0);
  assert.equal(TIMER_CONFIRM_MS, 12 * 3_600_000);
  assert.equal(needsLongConfirm(t, t0 + TIMER_CONFIRM_MS), false, "exactly 12 h needs no confirm");
  assert.equal(needsLongConfirm(t, t0 + TIMER_CONFIRM_MS + 1000), true);
  const later = t0 + 15 * 3_600_000;
  const capped = stopTimer(t, later, 3, "", "a", true);
  const kept = stopTimer(t, later, 3, "", "b", false);
  assert.ok(capped.ok && kept.ok);
  if (capped.ok) assert.equal(capped.session.minutes, 720);
  if (kept.ok) assert.equal(kept.session.minutes, 900);
  const forgotten = stopTimer(t, t0 + 3 * 86_400_000, 3, "", "c", false);
  assert.ok(forgotten.ok);
  if (forgotten.ok) assert.equal(forgotten.session.minutes, MAX_MINUTES);
  // Paused time does not count towards the cap.
  let p = pauseTimer(t, t0 + 11 * 3_600_000);
  p = resumeTimer(p, t0 + 30 * 3_600_000);
  assert.equal(needsLongConfirm(p, t0 + 30 * 3_600_000 + 30 * 60_000), false);
  assert.equal(needsLongConfirm(p, t0 + 31 * 3_600_000 + 1000), true);
});

test("ISO weeks: Monday start in local time, week 53 and year boundaries", () => {
  assert.equal(weekLabel(at(2026, 1, 1, 12)), "2026-W01");
  assert.equal(weekLabel(at(2026, 12, 31, 12)), "2026-W53");
  assert.equal(weekLabel(at(2027, 1, 3, 23, 59)), "2026-W53");
  assert.equal(weekLabel(at(2027, 1, 4, 0, 0)), "2027-W01");
  assert.equal(weekLabel(at(2024, 12, 30, 12)), "2025-W01");
  assert.deepEqual(isoWeek(at(2021, 1, 3)), { year: 2020, week: 53 });
  assert.equal(dayKey(startOfWeek(at(2026, 12, 16, 22, 51))), "2026-12-14");
  assert.equal(dayKey(startOfWeek(at(2026, 12, 14, 0, 0))), "2026-12-14");
  assert.equal(dayKey(startOfWeek(at(2026, 12, 20, 23, 59))), "2026-12-14");
  assert.equal(dayKey(startOfWeek(at(2026, 12, 21, 0, 0))), "2026-12-21");
});

test("DST weeks: spring and autumn weeks still have 7 distinct local days starting at midnight", () => {
  for (const anchor of [at(2026, 3, 29, 12), at(2026, 10, 25, 12)]) {
    const days = weekDays(startOfWeek(anchor));
    assert.equal(days.length, 7);
    assert.equal(new Set(days.map(dayKey)).size, 7);
    for (const d of days) {
      const date = new Date(d);
      assert.equal(date.getHours(), 0);
      assert.equal(date.getMinutes(), 0);
    }
    assert.equal(new Date(days[0]).getDay(), 1, "Monday");
    assert.equal(new Date(days[6]).getDay(), 0, "Sunday");
  }
  // Spring: Sunday 29 March 2026 has 23 h, autumn Sunday 25 October has 25 h.
  assert.equal(addDays(at(2026, 3, 29), 1) - at(2026, 3, 29), 23 * 3_600_000);
  assert.equal(addDays(at(2026, 10, 25), 1) - at(2026, 10, 25), 25 * 3_600_000);
  // The next week after a DST week still starts on Monday 00:00.
  assert.equal(dayKey(addDays(startOfWeek(at(2026, 3, 29, 12)), 7)), "2026-03-30");
  assert.equal(dayKey(addDays(startOfWeek(at(2026, 10, 25, 12)), 7)), "2026-10-26");
  // Sessions on the DST Sunday land on that Sunday, not on Saturday or Monday.
  const spring = weekStats([S("a", "A", at(2026, 3, 29, 22, 0), 60)], at(2026, 3, 25));
  assert.deepEqual(spring.map((d) => d.minutes), [0, 0, 0, 0, 0, 0, 60]);
  const autumn = weekStats([S("a", "A", at(2026, 10, 25, 23, 0), 60)], at(2026, 10, 21));
  assert.deepEqual(autumn.map((d) => d.minutes), [0, 0, 0, 0, 0, 0, 60]);
});

test("midnight split: proportional across days, parts always add up", () => {
  assert.deepEqual(
    splitByDay({ start: at(2026, 1, 5, 23, 0), minutes: 120 }).map((p) => [dayKey(p.day), p.minutes]),
    [["2026-01-05", 60], ["2026-01-06", 60]],
  );
  assert.deepEqual(
    splitByDay({ start: at(2026, 1, 5, 23, 30), minutes: 90 }).map((p) => [dayKey(p.day), p.minutes]),
    [["2026-01-05", 30], ["2026-01-06", 60]],
  );
  // Ends exactly at midnight: all on the first day.
  assert.deepEqual(splitByDay({ start: at(2026, 1, 5, 23, 0), minutes: 60 }).map((p) => [dayKey(p.day), p.minutes]), [["2026-01-05", 60]]);
  // Starts at midnight: all on that day.
  assert.deepEqual(splitByDay({ start: at(2026, 1, 6, 0, 0), minutes: 30 }).map((p) => [dayKey(p.day), p.minutes]), [["2026-01-06", 30]]);
  // Sunday to Monday crosses the week boundary: each week gets its own part.
  const sess = [S("a", "A", at(2026, 12, 20, 23, 0), 180)];
  assert.equal(weekStats(sess, at(2026, 12, 16))[6].minutes, 60);
  assert.equal(weekStats(sess, at(2026, 12, 23))[0].minutes, 120);
  // Three days (24 h max session) and the DST night: by real wall-clock time, sum stays exact.
  const long = splitByDay({ start: at(2026, 1, 5, 22, 0), minutes: MAX_MINUTES });
  assert.deepEqual(long.map((p) => p.minutes), [120, 1320]);
  const dst = splitByDay({ start: at(2026, 3, 28, 23, 0), minutes: 120 });
  assert.deepEqual(dst.map((p) => [dayKey(p.day), p.minutes]), [["2026-03-28", 60], ["2026-03-29", 60]]);
  const autumn = splitByDay({ start: at(2026, 10, 24, 23, 30), minutes: 1500 });
  assert.deepEqual(autumn.map((p) => [dayKey(p.day), p.minutes]), [["2026-10-24", 30], ["2026-10-25", 1470]]);
  for (let i = 1; i <= 200; i++) {
    const start = at(2026, 1, 1) + i * 7_919_000;
    const minutes = (i * 37) % MAX_MINUTES || 1;
    assert.equal(splitByDay({ start, minutes }).reduce((a, b) => a + b.minutes, 0), minutes);
  }
  // Rounding: 23:59:30 start, 3 minutes: 0.5 / 2.5 -> largest remainder keeps the total at 3.
  const odd = splitByDay({ start: at(2026, 1, 5, 23, 59) + 30_000, minutes: 3 });
  assert.equal(odd.reduce((a, b) => a + b.minutes, 0), 3);
});

test("statistics: per day, per week (last N weeks), per game with average mood", () => {
  const now = at(2026, 12, 16, 22, 0);
  const sessions = [
    S("a", "Hades", at(2026, 12, 14, 18, 0), 90, 5),
    S("b", "hades", at(2026, 12, 16, 20, 0), 30, 4),
    S("c", "Celeste", at(2026, 12, 15, 10, 0), 45, 2),
    S("d", "Celeste", at(2026, 12, 7, 10, 0), 60, 3),
    S("e", "Tetris", at(2026, 10, 1, 10, 0), 10, 1),
  ];
  assert.deepEqual(weekStats(sessions, now).map((d) => d.minutes), [90, 45, 30, 0, 0, 0, 0]);
  const weeks = weeklyTotals(sessions, now, 4);
  assert.deepEqual(weeks.map((w) => w.label), ["2026-W48", "2026-W49", "2026-W50", "2026-W51"]);
  assert.deepEqual(weeks.map((w) => w.minutes), [0, 0, 60, 165]);
  const games = gameStats(sessions);
  assert.deepEqual(games.map((g) => [g.game, g.minutes, g.sessions, g.avgMood]), [
    ["Hades", 120, 2, 4.5],
    ["Celeste", 105, 2, 2.5],
    ["Tetris", 10, 1, 1],
  ]);
  assert.equal(minutesByDay(sessions).get(at(2026, 12, 14)), 90);
  assert.deepEqual(gameStats([]), []);
  // Average mood rounds to one decimal.
  assert.equal(gameStats([S("x", "A", now, 1, 5), S("y", "A", now, 1, 4), S("z", "A", now, 1, 4)])[0].avgMood, 4.3);
});

test("sessions: validation and datetime-local round trip", () => {
  const ok = { id: "s1", game: "  Zelda  ", start: at(2026, 12, 1, 18), minutes: 60, mood: 4, note: " x " };
  assert.deepEqual(validSession(ok), { id: "s1", game: "Zelda", start: at(2026, 12, 1, 18), minutes: 60, mood: 4, note: "x" });
  assert.deepEqual(validSession({ ...ok, note: undefined })?.note, "");
  for (const bad of [
    null,
    [],
    { ...ok, id: "" },
    { ...ok, id: "bad id!" },
    { ...ok, game: "   " },
    { ...ok, game: 5 },
    { ...ok, start: "2026-01-01" },
    { ...ok, start: 0 },
    { ...ok, minutes: 0 },
    { ...ok, minutes: 1.5 },
    { ...ok, minutes: MAX_MINUTES + 1 },
    { ...ok, mood: 0 },
    { ...ok, mood: 6 },
    { ...ok, mood: "3" },
    { ...ok, note: 7 },
  ])
    assert.equal(validSession(bad), null, JSON.stringify(bad));
  assert.equal(validSession({ ...ok, game: "x".repeat(200) })?.game.length, 80);
  assert.equal(validSession({ ...ok, note: "y".repeat(900) })?.note.length, 500);
  const ms = at(2026, 3, 29, 14, 5);
  assert.equal(toLocalDateTime(ms), "2026-03-29T14:05");
  assert.equal(parseLocalDateTime("2026-03-29T14:05"), ms);
  assert.equal(parseLocalDateTime("2026-02-30T10:00"), null);
  assert.equal(parseLocalDateTime(""), null);
});
