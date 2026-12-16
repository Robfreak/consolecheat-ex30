import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MOOD_EMOJI, MOODS } from "./diary.ts";
import { copy, fill, initialLang, isLang } from "./messages.ts";

function shape(value: unknown, path = ""): string[] {
  if (typeof value === "string") return [path + ":" + [...value.matchAll(/\{([A-Za-z0-9]+)\}/g)].map((m) => m[1]).sort().join(",")];
  if (Array.isArray(value)) return [path + ":len" + value.length, ...value.flatMap((v, i) => shape(v, path + "[" + i + "]"))];
  if (value && typeof value === "object") return Object.keys(value).sort().flatMap((key) => shape((value as Record<string, unknown>)[key], path + "." + key));
  return [path + ":?"];
}

test("German and English have the same keys and placeholders", () => {
  assert.deepEqual(shape(copy.de), shape(copy.en));
  for (const lang of ["de", "en"] as const) for (const line of shape(copy[lang])) assert.ok(!line.endsWith(":?"), line);
});

test("German is the default language", () => {
  assert.equal(initialLang(null), "de");
  assert.equal(initialLang("fr"), "de");
  assert.equal(initialLang("en"), "en");
  assert.ok(isLang("de"));
  assert.equal(fill("{a} und {b}", { a: 1 }), "1 und {b}");
});

test("mood scale 1-5 has an emoji and a text label in both languages; the long-timer question is exact", () => {
  assert.deepEqual([...MOODS], [1, 2, 3, 4, 5]);
  for (const m of MOODS) {
    assert.ok(MOOD_EMOJI[m]);
    for (const lang of ["de", "en"] as const) assert.ok(copy[lang].moods[m].length > 1);
  }
  assert.equal(new Set(MOODS.map((m) => MOOD_EMOJI[m])).size, 5);
  assert.match(copy.de.longAsk, /^Session wirklich so lang\?/);
  assert.equal(copy.de.days.length, 7);
  assert.equal(copy.de.days[0], "Mo");
  for (const lang of ["de", "en"] as const) {
    assert.match(copy[lang].storageNote, /consolecheat-diary-v1/);
    assert.equal(fill(copy[lang].importPreview, { fresh: 12, conflicts: 3, identical: 0, invalid: 1 }).startsWith("12 "), true);
  }
  assert.match(fill(copy.de.importPreview, { fresh: 12, conflicts: 3, identical: 0, invalid: 0 }), /^12 neu, 3 Konflikte/);
});

test("the diary wires a11y: live region, chart titles, data tables, confirm dialogs, no global shortcuts", () => {
  const ui = readFileSync(new URL("./Diary.tsx", import.meta.url), "utf8");
  const charts = readFileSync(new URL("./charts.tsx", import.meta.url), "utf8");
  assert.match(ui, /aria-live="polite"/);
  assert.equal((ui.match(/<table className="data-table"/g) ?? []).length, 3, "a table under each chart");
  assert.equal((ui.match(/<(VBarChart|HBarChart) /g) ?? []).length, 3);
  assert.match(charts, /role="img"/);
  assert.match(charts, /<title id=/);
  assert.match(ui, /role="alertdialog"/);
  assert.match(ui, /removeId === s\.id/);
  assert.match(ui, /visibilitychange/);
  assert.match(ui, /needsLongConfirm\(timer, now\)/);
  assert.doesNotMatch(ui, /addEventListener\("keydown"/, "no global shortcuts");
  assert.doesNotMatch(ui + charts, /chart\.js|recharts|d3|apexcharts/i);
  const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /html\[data-theme="light"\]/);
  assert.match(css, /\.chart \.bar/);
});
