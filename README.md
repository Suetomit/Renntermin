# Gurkensöhne Cup

Die Webseite und die Technik hinter unserer privaten F1-25-Liga: Termine, Wertung, Statistiken, Live-Timing,
Presse mit Lätti, Gurkengarten (Karten, Quiz, Casino, Lotto, Predict) und Discord-Bots.

**Neu hier? Dann lies zuerst diese Datei. Wie du etwas änderst, steht in [WARTUNG.md](WARTUNG.md).**

## Die 4 Systeme und wie sie zusammenspielen

```
   F1 25 (Spiel)
        │  UDP-Pakete
        ▼
 ┌──────────────────┐   schreibt live + Archiv    ┌─────────────────────────────┐
 │ 4. telemetry/    │ ──────────────────────────► │                             │
 │ (dein PC)        │                             │   2. FIREBASE               │
 └──────────────────┘                             │   Realtime Database         │
                                                  │   (die gemeinsame Ablage)   │
 ┌──────────────────┐   liest + schreibt          │                             │
 │ bots/            │ ◄─────────────────────────► │                             │
 │ (GitHub Actions: │                             │                             │
 │  Discord, Presse,│                             │                             │
 │  Rivalitäten)    │                             │                             │
 └──────────────────┘                             │                             │
                                                  │                             │
 ┌──────────────────┐   Punkte, Karten, Lotto ... │                             │
 │ 3. worker/       │ ◄─────────────────────────► │                             │
 │ (Cloudflare)     │                             └──────────────▲──────────────┘
 └────────▲─────────┘                                            │ liest direkt
          │ POST (Fahrer + PIN)                                  │
          │                                                      │
 ┌────────┴─────────────────────────────────────────────────────┴──────┐
 │ 1. WEBSEITE (GitHub Pages): index.html, admin.html, *.js            │
 └─────────────────────────────────────────────────────────────────────┘
```

| # | System | Wo liegt es? | Was macht es? |
|---|---|---|---|
| 1 | **Webseite** | GitHub Pages (`index.html`, `admin.html`, `css/`, `js/`) | Zeigt alles an. Lesen geht direkt aus Firebase, Schreiben von Punkten/Karten/Lotto nur über den Worker. |
| 2 | **Firebase** | Google (Realtime Database `gurkensohne-cup`) | Speichert alle Daten. Welche Pfade es gibt und wer sie benutzt: [firebase/DATENPFADE.md](firebase/DATENPFADE.md) |
| 3 | **Worker** | Cloudflare, Code in `worker/` | Das Backend. Prüft Fahrer + PIN und verwaltet Gurkenpunkte, Karten, Quiz, Casino, Lotto, Predict und Lätti. |
| 4 | **Telemetrie-Skript** | Dein PC, Code in `telemetry/` | Liest die UDP-Daten aus dem Spiel und schickt Live-Timing und Archiv nach Firebase. |
| + | **Bots** | GitHub Actions, Code in `bots/` | Kleine Programme, die regelmäßig laufen: Discord-Termine, Erinnerungen, Lätti-Fragen, Rivalitäten. |

Wichtig: Die Bots und das Telemetrie-Skript sprechen **direkt mit Firebase**. Nur die Webseite spricht mit dem Worker.

## Was liegt wo?

```
index.html, admin.html          Die Seiten (nur Gerüst: Aufbau der Seite)
css/                            Design (site.css = Hauptseite, admin.css = Admin)
js/config.js                    Firebase-Zugang und Worker-Adresse (einzige Stelle)
js/shared/                      Gemeinsame Stammdaten (Teamfarben, Kalender, Punkte) und Rivalitäten-Regeln
js/site/main.js                 Logik der Hauptseite
js/admin/                       Logik des Admin-Bereichs (main.js, Racenet-Import, Predict-Admin)
js/garden/                      Gurkengarten (Garten, Quiz, Karten, Casino, Lotto, Predict)
js/press/                       Lätti / Presse
bilder/                         Alle Bilder, sortiert (fahrer, helme, strecken, laender, teamchefs, podium, allgemein)
worker/                         Cloudflare-Worker (siehe worker/README-WORKER.md)
bots/                           Discord-/Presse-/Rivalitäten-Bots, gemeinsame Hilfen in bots/lib/
telemetry/                      Lokales Telemetrie-Skript (siehe telemetry/README-TELEMETRIE.md)
firebase/                       Doku der Datenpfade und Kopie der Datenbank-Regeln
.github/workflows/              Zeitpläne und Automatik (Bots, Worker-Deploy)
```

## Telemetrie starten (am Renntag)

1. Im Spiel: *Einstellungen → Telemetrie*: UDP **An**, Format **2024**, IP **127.0.0.1**, Port **20777**.
2. Im Ordner `telemetry/` auf dem PC `Telemetry.bat` doppelklicken. Die Datei prüft alles und erklärt Fehler.
3. Nach dem Rennen mit `Strg+C` beenden. Bei zwei Rennen am Tag: Rennen 1 im Admin als "gefahren" markieren, dann neu starten.

Damit es Live-Daten gibt, braucht der PC einmalig die Datei `serviceAccountKey.json` im Ordner `telemetry/` (geheim, nie auf GitHub!).
