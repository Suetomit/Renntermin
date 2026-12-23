# Wartung: Wo ändere ich was?

Für Leute ohne Programmiererfahrung. Zum Überblick, wie alles zusammenhängt, siehe [README.md](README.md).

## Die wichtigste Regel
**Der Code auf GitHub ist immer die Wahrheit.** Nichts im Cloudflare-Dashboard am Code ändern, nichts doppelt pflegen.
Cloudflare bekommt den Worker automatisch von GitHub.

## Wo ändere ich was?

| Ich will ... | Datei |
|---|---|
| Design der Hauptseite (Farben, Abstände) | `css/site.css` (ganz oben die Farben als Variablen) |
| Aufbau/Texte der Hauptseite, Logik (Wertung, Termin, Live ...) | `index.html` (Gerüst) und `js/site/main.js` (Logik, mit Abschnittsüberschriften) |
| Den Admin-Bereich | `admin.html`, `css/admin.css`, `js/admin/main.js` |
| Gurkengarten (Garten, Quiz, Karten) | `js/garden/garden-module.js` |
| Casino / Lotto / Predict (Oberfläche) | `js/garden/casino-ui.mjs`, `lotto-ui.mjs`, `predict-ui.mjs` |
| Presse / Lätti (Oberfläche) | `js/press/press-module.js` |
| Worker-Adresse oder Firebase-Zugang der Seite | `js/config.js` (einzige Stelle) |
| Teamfarben, Rennkalender, Punktetabelle, Helm-Zuordnung | `js/shared/constants.js` |
| In welchem Ordner ein Bild gesucht wird | `js/shared/assets.js` |
| Spielregeln, Preise, Limits, Lätti-Persönlichkeit | `worker/src/config.js`, `worker/src/routes/…`, `worker/src/cards/…` |
| Interview-Regeln (Rundenzahl, Themenwechsel, Priorität) und Titelblatt-Bildmodell | `worker/src/config.js` (`INTERVIEW`, `IMAGE`) |
| Aufbau des Interviews und der KI-Ausgabe (Zustände, JSON) | `worker/src/routes/interview.js` |
| Welche Themen Lätti aus Rennen, Zitaten, Sticheleien zieht | `worker/src/lib/dossier.js` |
| Design des Titelblatts auf der Presse-Seite | `js/press/press-module.js` (Abschnitt `COVER_CSS`) |
| Zeit pro Quizfrage (10 oder 20 Sekunden je Fragenart) | `worker/src/routes/quiz.js` (`QUIZ_SECONDS`) |
| Discord-Erinnerungen, Quorum-Regel | `bots/discord-reminder-bot.mjs` |
| Discord-Termin-Ankündigung | `bots/discord-event-bot.mjs` |
| Lätti-Interviewfragen | `bots/press-bot.mjs` |
| Rivalitäten | `bots/rivalry-bot.mjs` und `js/shared/rivalry.js` |
| Discord-IDs der Fahrer | `bots/lib/config.mjs` |
| Zeitpläne der Bots | `.github/workflows/*.yml` (Zeile `cron:`) |
| Port, Firebase-Adresse des Telemetrie-Skripts | `telemetry/config.py` |
| Welche Daten wo in Firebase liegen | `firebase/DATENPFADE.md` |

## Änderung hochladen

**Eine Datei ändern (am einfachsten):** Datei auf GitHub öffnen → Stift-Symbol → ändern → *Commit changes*.
**Eine ganze Datei ersetzen:** *Add file → Upload files*, die Datei mit **gleichem Namen** hochladen. Bei Dateien in Unterordnern (z. B. `js/site/main.js`) zuerst im Repo den Ordner öffnen und dort hochladen, sonst landet sie im Hauptordner.
Ordner kann GitHub im Browser nicht hochladen, nur einzelne Dateien.

| Was geändert | Wann gilt es? |
|---|---|
| Webseite (`index.html`, `css/`, `js/`, Bilder) | nach ca. 1 Minute (GitHub Pages), Seite mit `Strg+F5` neu laden |
| `worker/…` | automatisch nach ca. 1 Minute (bei Änderung per Patcher: *Actions → Worker deployen → Run workflow* von Hand starten). Prüfen: Reiter *Actions → Worker deployen* muss grün sein |
| `bots/…` | beim nächsten geplanten Lauf. Sofort testen: *Actions →* Bot wählen → *Run workflow* |
| `telemetry/…` | Dateien lokal auf dem PC ersetzen |

## Worker und Cloudflare

- Code ändern: nur in `worker/` auf GitHub (siehe oben). Die Aktion "Worker deployen" lädt ihn hoch.
- Geheimnisse (Secrets) und Einstellungen im Cloudflare-Dashboard unter *laetti-press → Settings → Variables and Secrets*:
  `DRIVER_PINS`, `GEMINI_API_KEY`, `CASINO_KEY`. Die Datenbank-Adresse und der Zeitplan stehen in `worker/wrangler.jsonc`.
- **Notbremse bei einem Fehler:** Cloudflare → *laetti-press → Deployments* → ältere Version → *Rollback*.
- Fehler suchen: Cloudflare → *laetti-press → Observability / Logs*.

## Bilder

Alle Bilder liegen im Ordner `bilder/`. In Firebase (Admin → Fahrer → "Foto", Admin → Design → "Hintergrund") und im Worker steht
weiterhin **nur der Dateiname**. Die Seite sucht ihn automatisch im richtigen Unterordner, nach diesem Muster:

| Dateiname | Ordner |
|---|---|
| `helmet_<team>.png` | `bilder/helme/` |
| `principal_<name>.png` | `bilder/teamchefs/` |
| `icon_<name>_<stufe>.png` | `bilder/icons/` |
| `<strecke>-gp.png` | `bilder/strecken/` |
| `<Land>.avif` | `bilder/laender/` |
| `podium-<kürzel>.gif` | `bilder/podium/` |
| `logo.png`, `favicon.png`, `header_banner.png` und die Hintergrundbilder | `bilder/allgemein/` |
| alles andere (also Fahrerfotos) | `bilder/fahrer/` |

**Neues Bild hinzufügen:** in den passenden Unterordner hochladen (Ordner im Repo öffnen, *Add file → Upload files*), im Admin nur den
Dateinamen eintragen. Ein neues Hintergrundbild für das Design legst du in `bilder/allgemein/` und trägst im Admin
`allgemein/dateiname.jpg` ein (oder einen https-Link).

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
