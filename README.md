# Spiele-Tagebuch · consolecheat-ex30

Spielsessions mit Spiel, Beginn, Dauer, Stimmung und Notiz festhalten, mit Session-Timer auf Knopfdruck, Statistiken pro Woche und pro Spiel und JSON-Export/-Import. Teil der consolecheat-Werkzeuge. Inoffiziell, nicht von Sony.

**Live:** https://robfreak.github.io/consolecheat-ex30/ (nachdem GitHub Pages eingeschaltet ist, siehe unten)

## Sessions

- Felder: Spiel (frei, höchstens 80 Zeichen), Beginn (Datum und Uhrzeit, Ortszeit), Dauer (1 Minute bis 24 Stunden, intern **ganze Minuten**), Stimmung **1–5** mit Emoji und Text (1 😞 Mies, 2 🙁 Eher schlecht, 3 😐 Okay, 4 🙂 Gut, 5 😄 Super), Notiz (optional, höchstens 500 Zeichen).
- Anlegen, bearbeiten, löschen. Löschen fragt vorher nach.
- Spielnamen-Vorschläge kommen aus der Merkliste (siehe unten) und aus den eigenen Sessions.

## Session-Timer

- Start, Pause, Fortsetzen, Stopp. Stopp öffnet „Session abschließen“ (Stimmung, Notiz) und legt danach eine Session an. „Timer verwerfen“ fragt nach.
- Gespeichert werden nur Zeitstempel, kein laufender Zähler: `{ game, firstStart, startedAt, elapsedMs }`. `startedAt` ist der Beginn des laufenden Abschnitts (oder `null` in der Pause), `elapsedMs` die Summe der abgeschlossenen Abschnitte (ändert sich nur bei Pause). Dauer = `elapsedMs + (Date.now() − startedAt)`. Neu laden oder ein versteckter Tab verlieren daher keine Zeit; beim Zurückkehren in den Tab wird die Anzeige sofort neu berechnet. Pausen zählen nicht.
- Unter 30 Sekunden entsteht keine Session (der Timer bleibt pausiert). Gerundet wird auf die nächste ganze Minute.
- **12-Stunden-Grenze**: Läuft der Timer länger als 12 h (Pausen nicht mitgezählt), fragt die Seite „Session wirklich so lang?“ und bietet „Auf 12 Std. kürzen“ oder „Ja, so lang“. Mehr als 24 h werden auf 24 h (Höchstdauer einer Session) gekürzt.
- Beginn der Session ist der Start des ersten Abschnitts.

## Statistiken

- Eigene SVG-Balkendiagramme ohne Bibliothek, Farben über CSS-Variablen (hell und dunkel). Unter jedem Diagramm steht eine Tabelle mit denselben Zahlen.
- **Spielzeit pro Tag** einer Woche (Mo–So) mit Vor/Zurück, **Spielzeit pro Woche** (letzte 4, 8 oder 12 Wochen), **pro Spiel** (Gesamtzeit, Anzahl Sessions, Ø Stimmung auf eine Nachkommastelle). Spiele werden ohne Groß-/Kleinschreibung zusammengefasst.
- Wochen sind **ISO-Wochen**: Montag 00:00 bis Sonntag 24:00 in **Ortszeit**, Wochennummer nach ISO 8601. Tage werden über Kalenderfelder (`new Date(j, m, t + 1)`) gebildet, nie über „+ 24 h“, damit ein Zeitumstellungstag (23 oder 25 h) weder verschluckt noch doppelt gezählt wird.
- **Über Mitternacht**: Eine Session wird anteilig nach echter Uhrzeit auf die Tage verteilt (23:00 + 2 h ergibt 60 min am Starttag und 60 min am Folgetag). Gerundet wird nach dem Verfahren der größten Reste, die Teile ergeben immer genau die Session-Dauer. Eine Session von Sonntag auf Montag verteilt sich so auch auf zwei Wochen.

## Merkliste (nur lesen)

`consolecheat-ex6-merkliste-v1` (`{ schema: "consolecheat-ex6-merkliste", version: 1, lists: { playing, backlog, completed, wishlist } }`) wird nur per `getItem` in `try/catch` gelesen, beim Laden und wenn der Tab wieder den Fokus bekommt, und nie geschrieben. Fehlt sie oder ist sie kaputt, ist der Spielname einfach freier Text.

## Export und Import

Format:

```json
{
  "schema": "consolecheat-diary",
  "version": 1,
  "exportedAt": "2026-12-16T21:00:00.000Z",
  "sessions": [
    { "id": "s…", "game": "Hades", "start": 1765915200000, "minutes": 90, "mood": 4, "note": "" }
  ]
}
```

- `start` ist ein Zeitstempel in Millisekunden (UTC-Epoche), `minutes` eine ganze Zahl 1–1440, `mood` 1–5, `id` 1–40 Zeichen `[A-Za-z0-9_-]`. Das ganze Speicherobjekt (mit `settings` und `activeTimer`) wird ebenfalls akzeptiert, importiert werden nur die Sessions.
- Geprüft werden Größe (höchstens 2 MB), JSON, `schema`, `version` (nur 1) und dass `sessions` eine Liste ist (höchstens 5000). Ungültige Einträge und doppelte IDs innerhalb der Datei werden übersprungen und gezählt.
- Vorschau, z. B. „12 neu, 3 Konflikte, 0 identisch, 1 ungültig übersprungen“. Konflikt = gleiche ID, anderer Inhalt.
- **Zusammenführen** nach ID ohne Duplikate; bei Konflikten wählbar „meine Version behalten“ (Standard) oder „importierte Version nehmen“. **Ersetzen** übernimmt nur die importierten Sessions. Erst „Import übernehmen“ ändert etwas; eine kaputte Datei zeigt nur eine Meldung.

## Speicher

Eigener Schlüssel `consolecheat-diary-v1`: `{ schema: "consolecheat-diary", version: 1, sessions, settings: { weeks }, activeTimer }`. Unlesbares, ein anderes Schema oder eine andere Version fällt auf die Standardwerte zurück (der alte Eintrag wird erst bei der nächsten Änderung ersetzt); einzelne ungültige Sessions werden übersprungen. Der Löschknopf unter Datenschutz entfernt nur diesen Schlüssel.

## Bedienung

Alles mit Tastatur (native Bedienelemente). Es gibt keine globalen Tastenkürzel und keine Gamepad-Steuerung, daher auch keine Konflikte mit Textfeldern.

## Offline

Keine Anfragen an Dritte: Schriften kommen per `@fontsource` (nur woff2) vom selben Host. `scripts/check-dist.mjs` prüft den Build.

## Entwickeln

```
npm ci
npm test        # node --experimental-strip-types --test src/diary/*.test.ts
npm run build   # tsc, vite build, check-dist
npm run preview # http://localhost:4310/consolecheat-ex30/
```

Code in `src/diary/`. Base-Pfad `/consolecheat-ex30/`. Die Kalendertests laufen in `Europe/Berlin`, damit sie echte Zeitumstellungen prüfen.

## GitHub Pages

Der Workflow `.github/workflows/pages.yml` testet, baut und veröffentlicht `dist/` auf den Branch `gh-pages`. Einmalig in den Repo-Einstellungen: **Settings → Pages → Deploy from a branch → `gh-pages` / `(root)`**.
