# Wartung: Wo ändere ich was?

Für Leute ohne Programmiererfahrung. Zum Überblick, wie alles zusammenhängt, siehe [README.md](README.md).

## Die wichtigste Regel
**Der Code auf GitHub ist immer die Wahrheit.** Nichts im Cloudflare-Dashboard am Code ändern, nichts doppelt pflegen.
Cloudflare bekommt den Worker automatisch von GitHub.

## Wo ändere ich was?

| Ich will ... | Datei |
|---|---|
| Design oder Texte der Hauptseite | `index.html` (oben im Block `<style>` das Design, darunter die Logik) |
| Den Admin-Bereich | `admin.html` |
| Gurkengarten (Garten, Quiz, Karten) | `garden-module.js` |
| Casino / Lotto / Predict (Oberfläche) | `casino-ui.mjs`, `lotto-ui.mjs`, `predict-ui.mjs` |
| Presse / Lätti (Oberfläche) | `press-module.js` |
| Spielregeln, Preise, Limits, Lätti-Persönlichkeit | `worker/src/config.js`, `worker/src/routes/…`, `worker/src/cards/…` |
| Discord-Erinnerungen, Quorum-Regel | `bots/discord-reminder-bot.mjs` |
| Discord-Termin-Ankündigung | `bots/discord-event-bot.mjs` |
| Lätti-Interviewfragen | `bots/press-bot.mjs` |
| Rivalitäten | `bots/rivalry-bot.mjs` und `rivalry.js` |
| Discord-IDs der Fahrer | `bots/lib/config.mjs` |
| Zeitpläne der Bots | `.github/workflows/*.yml` (Zeile `cron:`) |
| Port, Firebase-Adresse des Telemetrie-Skripts | `telemetry/config.py` |
| Welche Daten wo in Firebase liegen | `firebase/DATENPFADE.md` |

## Änderung hochladen

**Eine Datei ändern (am einfachsten):** Datei auf GitHub öffnen → Stift-Symbol → ändern → *Commit changes*.
**Eine ganze Datei ersetzen:** *Add file → Upload files*, die Datei mit **gleichem Namen** hochladen (ersetzt die alte).
Ordner kann GitHub im Browser nicht hochladen, nur einzelne Dateien.

| Was geändert | Wann gilt es? |
|---|---|
| Webseite (`index.html`, `*.js`, Bilder) | nach ca. 1 Minute (GitHub Pages), Seite mit `Strg+F5` neu laden |
| `worker/…` | automatisch nach ca. 1 Minute. Prüfen: Reiter *Actions → Worker deployen* muss grün sein |
| `bots/…` | beim nächsten geplanten Lauf. Sofort testen: *Actions →* Bot wählen → *Run workflow* |
| `telemetry/…` | Dateien lokal auf dem PC ersetzen |

## Worker und Cloudflare

- Code ändern: nur in `worker/` auf GitHub (siehe oben). Die Aktion "Worker deployen" lädt ihn hoch.
- Geheimnisse (Secrets) und Einstellungen im Cloudflare-Dashboard unter *laetti-press → Settings → Variables and Secrets*:
  `DRIVER_PINS`, `GEMINI_API_KEY`, `CASINO_KEY`. Die Datenbank-Adresse und der Zeitplan stehen in `worker/wrangler.jsonc`.
- **Notbremse bei einem Fehler:** Cloudflare → *laetti-press → Deployments* → ältere Version → *Rollback*.
- Fehler suchen: Cloudflare → *laetti-press → Observability / Logs*.

## Neuen Fahrer hinzufügen

1. Admin-Seite → Tab *Fahrer*: Fahrer eintragen und speichern.
2. Cloudflare → `DRIVER_PINS` um den Fahrer mit seiner PIN ergänzen (sonst kann er sich im Gurkengarten nicht anmelden).
3. `bots/lib/config.mjs`: Discord-ID eintragen (und Kurzname in `DEFAULT_HUMANS`).
4. Optional eigene Sammelkarte: `worker/src/cards/core.js` (Liste `HUMANS`).

## Wo stehen die Geheimnisse?

| Wo | Was |
|---|---|
| GitHub → *Settings → Secrets and variables → Actions* | `FIREBASE_DB_URL`, `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID`, `DISCORD_ANNOUNCE_CHANNEL_ID`, `DISCORD_VOICE_CHANNEL_ID`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `WEBSITE_URL`, `FIREBASE_SERVICE_ACCOUNT` (Rivalry-Bot), `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` |
| Cloudflare (Worker) | `DRIVER_PINS`, `GEMINI_API_KEY`, `CASINO_KEY` |
| Nur auf deinem PC | `telemetry/serviceAccountKey.json` (steht in `.gitignore`, nie hochladen!) |

## Wenn etwas nicht funktioniert

- **Bot meldet nichts / Rot im Reiter *Actions*:** Lauf anklicken, rote Zeile lesen. Häufig fehlt ein Secret.
- **Gurkengarten lädt nicht / "Server nicht erreichbar":** Cloudflare-Logs prüfen, ggf. Rollback.
- **Seite leer oder Fehler:** Im Browser `F12` → Reiter *Konsole*, die rote Meldung merken.
- **Telemetrie:** `Telemetry.bat` erklärt die häufigsten Fehler selbst (Python, Paket, Schlüssel, Port).

## Bekannte offene Punkte

- Die Firebase-Datenbank-Regeln sind noch komplett offen (jeder kann lesen und schreiben). Das Sperren ist ein eigener Schritt,
  weil dann Worker (Secret `FIREBASE_SERVICE_ACCOUNT`), Bots und Seite angepasst werden müssen.
- Die Seite (`index.html`, `admin.html`, Module) hat die Firebase-Zugangsdaten und die Worker-Adresse noch mehrfach im Code.
