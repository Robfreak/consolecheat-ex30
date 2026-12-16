import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MERKLISTE_KEY, parseMerkliste, readMerkliste, suggestions } from "./merkliste.ts";
import { STORE_KEY, emptyState, loadState, parseState, resetStore, saveState, serializeState } from "./storage.ts";

class Mem {
  data = new Map<string, string>();
  writes: string[] = [];
  getItem(k: string) {
    return this.data.has(k) ? (this.data.get(k) as string) : null;
  }
  setItem(k: string, v: string) {
    this.writes.push(k);
    this.data.set(k, String(v));
  }
  removeItem(k: string) {
    this.writes.push("-" + k);
    this.data.delete(k);
  }
}

const T = new Date(2026, 11, 1, 18).getTime();
const sess = (id: string) => ({ id, game: "A", start: T, minutes: 30, mood: 3, note: "" });

test("storage: round trip with schema, version, sessions, settings and the active timer", () => {
  const m = new Mem();
  const state = { ...emptyState(), sessions: [sess("s1")], settings: { weeks: 12 as const }, activeTimer: { game: "A", firstStart: T, startedAt: T, elapsedMs: 0 } };
  assert.ok(saveState(m, state));
  const raw = JSON.parse(m.getItem(STORE_KEY) as string);
  assert.equal(raw.schema, "consolecheat-diary");
  assert.equal(raw.version, 1);
  assert.deepEqual(Object.keys(raw).sort(), ["activeTimer", "schema", "sessions", "settings", "version"]);
  const back = loadState(m);
  assert.equal(back.status, "ok");
  assert.deepEqual(back.state, state);
  assert.deepEqual(m.writes, [STORE_KEY], "only its own key is written");
});

test("storage: missing, corrupt, wrong schema/version and blocked storage fall back to defaults", () => {
  assert.deepEqual(loadState(new Mem()), { state: emptyState(), status: "empty", skipped: 0 });
  for (const raw of ["{", "null", "[]", '"x"', JSON.stringify({ schema: "consolecheat-diary", version: 2, sessions: [] }), JSON.stringify({ schema: "other", version: 1 })]) {
    const m = new Mem();
    m.data.set(STORE_KEY, raw);
    const res = loadState(m);
    assert.equal(res.status, "corrupt", raw);
    assert.deepEqual(res.state, emptyState());
    assert.equal(m.getItem(STORE_KEY), raw, "loading never overwrites a corrupt entry");
  }
  const blocked = { getItem() { throw new Error("SecurityError"); } };
  assert.equal(loadState(blocked).status, "blocked");
  assert.equal(loadState(null).status, "blocked");
  assert.equal(saveState({ setItem() { throw new Error("QuotaExceeded"); } }, emptyState()), false);
});

test("storage: invalid sessions, duplicate ids, bad settings and a broken timer are dropped individually", () => {
  const raw = JSON.stringify({
    schema: "consolecheat-diary",
    version: 1,
    sessions: [sess("s1"), { id: "s2" }, sess("s1"), 5, sess("s3")],
    settings: { weeks: 7 },
    activeTimer: { firstStart: "x" },
  });
  const p = parseState(raw);
  assert.ok(p);
  assert.equal(p.skipped, 3);
  assert.deepEqual(p.state.sessions.map((s) => s.id).sort(), ["s1", "s3"]);
  assert.equal(p.state.settings.weeks, 8);
  assert.equal(p.state.activeTimer, null);
  assert.equal(parseState(serializeState(p.state))?.skipped, 0);
});

test("reset removes only consolecheat-diary-v1", () => {
  const m = new Mem();
  m.data.set(STORE_KEY, "{}");
  m.data.set(MERKLISTE_KEY, '{"keep":1}');
  m.data.set("consolecheat-theme", "dark");
  m.data.set("consolecheat-lang", "de");
  m.data.set("consolecheat-snake-v1", "{}");
  assert.ok(resetStore(m));
  assert.deepEqual([...m.data.keys()].sort(), ["consolecheat-ex6-merkliste-v1", "consolecheat-lang", "consolecheat-snake-v1", "consolecheat-theme"]);
  assert.deepEqual(m.writes, ["-" + STORE_KEY]);
  assert.equal(resetStore({ removeItem() { throw new Error("x"); } }), false);
});

test("Merkliste: read-only suggestions, missing or corrupt means free text", () => {
  const value = JSON.stringify({
    schema: "consolecheat-ex6-merkliste",
    version: 1,
    lists: { backlog: [{ name: "Celeste" }, { name: "  Hades  " }], playing: [{ name: "Elden Ring" }], completed: [{ name: "hades" }, { nope: 1 }, "x"], wishlist: "bad" },
  });
  const m = new Mem();
  m.data.set(MERKLISTE_KEY, value);
  const res = readMerkliste(m);
  assert.deepEqual(res, { ok: true, names: ["Elden Ring", "Celeste", "Hades"] });
  assert.equal(m.getItem(MERKLISTE_KEY), value, "byte-identical");
  assert.deepEqual(m.writes, [], "never written");
  assert.deepEqual(readMerkliste(new Mem()), { ok: false, reason: "missing" });
  for (const raw of ["{", "null", "[]", JSON.stringify({ schema: "x", version: 1, lists: {} }), JSON.stringify({ schema: "consolecheat-ex6-merkliste", version: 2, lists: {} }), JSON.stringify({ schema: "consolecheat-ex6-merkliste", version: 1, lists: [] })])
    assert.equal(parseMerkliste(raw).ok, false, raw);
  assert.deepEqual(readMerkliste({ getItem() { throw new Error("blocked"); } }), { ok: false, reason: "blocked" });
  assert.deepEqual(readMerkliste(null), { ok: false, reason: "blocked" });
  assert.deepEqual(suggestions(["Hades", "Celeste"], ["hades", "Tetris", "Tetris"]), ["Hades", "Celeste", "Tetris"]);
});

test("no source writes or removes the Merkliste key; the reset uses resetStore only", () => {
  const files = ["Diary.tsx", "App.tsx", "merkliste.ts", "storage.ts", "legal.tsx"].map((f) => readFileSync(new URL("./" + f, import.meta.url), "utf8"));
  for (const src of files) {
    assert.doesNotMatch(src, /setItem\(\s*MERKLISTE_KEY|removeItem\(\s*MERKLISTE_KEY|localStorage\.clear\(/);
  }
  const merk = files[2];
  assert.doesNotMatch(merk, /setItem|removeItem/);
  assert.match(merk, /try \{\s*return parseMerkliste\(storage\.getItem\(MERKLISTE_KEY\)\);/);
});
