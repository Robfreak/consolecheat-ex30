import assert from "node:assert/strict";
import test from "node:test";
import { exportJson, mergeSessions, parseImport, replaceSessions, type Session } from "./diary.ts";

const T = new Date(2026, 11, 1, 18).getTime();
const S = (id: string, game = "A", minutes = 30, mood: 1 | 2 | 3 | 4 | 5 = 3): Session => ({ id, game, start: T + Number(id.replace(/\D/g, "") || 0) * 60_000, minutes, mood, note: "" });
const file = (sessions: unknown, extra: Record<string, unknown> = {}) => JSON.stringify({ schema: "consolecheat-diary", version: 1, sessions, ...extra });

test("export round trip: exported files import as identical", () => {
  const local = [S("s1"), S("s2", "B")];
  const json = exportJson(local, T);
  const data = JSON.parse(json);
  assert.equal(data.schema, "consolecheat-diary");
  assert.equal(data.version, 1);
  const res = parseImport(json, local);
  assert.ok(res.ok);
  if (res.ok) assert.deepEqual([res.preview.fresh, res.preview.conflicts, res.preview.identical, res.preview.invalid], [0, 0, 2, 0]);
});

test("import preview counts new, conflicts, identical and skipped invalid entries", () => {
  const local = [S("s1"), S("s2"), S("s3")];
  const incoming = [S("s1"), { ...S("s2"), minutes: 99 }, { ...S("s3"), note: "changed" }, S("s4"), S("s5"), { id: "s6" }, "junk", { ...S("s7"), mood: 9 }, S("s4")];
  const res = parseImport(file(incoming), local);
  assert.ok(res.ok);
  if (!res.ok) return;
  const p = res.preview;
  assert.equal(p.fresh, 2);
  assert.equal(p.conflicts, 2);
  assert.equal(p.identical, 1);
  assert.equal(p.invalid, 4, "missing fields, a string, a bad mood and a duplicate id inside the file");
  assert.deepEqual(p.sessions.map((s) => s.id), ["s1", "s2", "s3", "s4", "s5"]);
});

test("import rejects bad files with a reason and never throws", () => {
  const cases: [string, string][] = [
    ["", "empty"],
    ["   ", "empty"],
    ["{nope", "json"],
    ["[]", "shape"],
    ["null", "shape"],
    ["42", "shape"],
    [JSON.stringify({ version: 1, sessions: [] }), "schema"],
    [JSON.stringify({ schema: "consolecheat-snake", version: 1, sessions: [] }), "schema"],
    [JSON.stringify({ schema: "consolecheat-diary", version: 2, sessions: [] }), "version"],
    [JSON.stringify({ schema: "consolecheat-diary", version: "1", sessions: [] }), "version"],
    [JSON.stringify({ schema: "consolecheat-diary", version: 1, sessions: {} }), "shape"],
    [file(Array.from({ length: 5001 }, (_, i) => S("s" + i))), "tooMany"],
  ];
  for (const [text, error] of cases) assert.deepEqual(parseImport(text, []), { ok: false, error }, text.slice(0, 60));
  assert.deepEqual(parseImport("{}", [], 3 * 1024 * 1024), { ok: false, error: "size" });
  assert.deepEqual(parseImport("x".repeat(2 * 1024 * 1024 + 1), []), { ok: false, error: "size" });
  // BOM and the full storage object (with settings and a timer) are accepted.
  const res = parseImport("\uFEFF" + file([S("s1")], { settings: { weeks: 4 }, activeTimer: null }), []);
  assert.ok(res.ok);
  // Prototype keys do nothing harmful.
  const proto = parseImport('{"schema":"consolecheat-diary","version":1,"sessions":[{"__proto__":{"x":1},"id":"s9","game":"A","start":' + T + ',"minutes":5,"mood":3}]}', []);
  assert.ok(proto.ok && proto.preview.sessions.length === 1);
  assert.equal(({} as Record<string, unknown>).x, undefined);
});

test("merge dedupes by id; conflict rule decides; replace drops the rest", () => {
  const local = [S("s1", "Mine"), S("s2")];
  const imported = [S("s1", "Theirs"), S("s3")];
  const keep = mergeSessions(local, imported);
  assert.deepEqual(keep.map((s) => s.id).sort(), ["s1", "s2", "s3"]);
  assert.equal(keep.find((s) => s.id === "s1")?.game, "Mine");
  const use = mergeSessions(local, imported, "useImported");
  assert.equal(use.find((s) => s.id === "s1")?.game, "Theirs");
  assert.equal(use.length, 3);
  // Merging twice changes nothing (idempotent).
  assert.deepEqual(mergeSessions(keep, imported), keep);
  // Newest first.
  assert.deepEqual(keep.map((s) => s.id), ["s3", "s2", "s1"]);
  assert.deepEqual(replaceSessions(imported).map((s) => s.id), ["s3", "s1"]);
  assert.equal(local.length, 2, "inputs are not mutated");
});
