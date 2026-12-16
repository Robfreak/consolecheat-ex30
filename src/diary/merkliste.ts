// Read-only view of the Spiele-Merkliste (consolecheat-ex6) for game-name suggestions.
// Only getItem is ever called on this key, inside try/catch; nothing here writes it.

export const MERKLISTE_KEY = "consolecheat-ex6-merkliste-v1";
export const MERKLISTE_SCHEMA = "consolecheat-ex6-merkliste";
const LISTS = ["playing", "backlog", "completed", "wishlist"] as const;

export type MerklisteResult = { ok: true; names: string[] } | { ok: false; reason: "missing" | "blocked" | "corrupt" };

export function parseMerkliste(raw: string | null): MerklisteResult {
  if (raw === null) return { ok: false, reason: "missing" };
  try {
    const data = JSON.parse(raw) as unknown;
    if (typeof data !== "object" || data === null || Array.isArray(data)) return { ok: false, reason: "corrupt" };
    const d = data as Record<string, unknown>;
    if (d.schema !== MERKLISTE_SCHEMA || d.version !== 1) return { ok: false, reason: "corrupt" };
    const lists = d.lists;
    if (typeof lists !== "object" || lists === null || Array.isArray(lists)) return { ok: false, reason: "corrupt" };
    const names: string[] = [];
    const seen = new Set<string>();
    for (const list of LISTS) {
      const rows = (lists as Record<string, unknown>)[list];
      if (!Array.isArray(rows)) continue;
      for (const row of rows) {
        if (typeof row !== "object" || row === null) continue;
        const n = (row as Record<string, unknown>).name;
        if (typeof n !== "string") continue;
        const name = n.replace(/\s+/g, " ").trim().slice(0, 80);
        const key = name.toLocaleLowerCase("de");
        if (!name || seen.has(key)) continue;
        seen.add(key);
        names.push(name);
        if (names.length >= 500) return { ok: true, names };
      }
    }
    return { ok: true, names };
  } catch {
    return { ok: false, reason: "corrupt" };
  }
}

/** getItem only, inside try/catch. */
export function readMerkliste(storage: Pick<Storage, "getItem"> | null): MerklisteResult {
  if (!storage) return { ok: false, reason: "blocked" };
  try {
    return parseMerkliste(storage.getItem(MERKLISTE_KEY));
  } catch {
    return { ok: false, reason: "blocked" };
  }
}

/** Suggestions: Merkliste names plus games already in the diary, de-duplicated, Merkliste first. */
export function suggestions(merkliste: readonly string[], diaryGames: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const n of [...merkliste, ...diaryGames]) {
    const k = n.toLocaleLowerCase("de");
    if (!n || seen.has(k)) continue;
    seen.add(k);
    out.push(n);
  }
  return out;
}
