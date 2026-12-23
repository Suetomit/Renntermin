# Cloudflare-Worker "laetti-press"

Der Worker ist das **Backend** der Website. Der Browser darf nie direkt Punkte, Karten oder Lotto-Scheine in die
Datenbank schreiben - das macht ausschließlich dieser Worker, nachdem er Fahrer + PIN geprüft hat.

```
Browser (GitHub Pages)  --POST JSON + PIN-->  Worker  --REST-->  Firebase Realtime Database
```

## Ordner

| Datei | Aufgabe |
|---|---|
| `wrangler.jsonc` | Name, Cron-Zeitplan, Datenbank-Adresse, Logs (ersetzt das Klicken im Dashboard) |
| `src/index.js` | Einstieg: Route erkennen, PIN prüfen, Tageslimit prüfen, Route ausführen, Cron |
| `src/config.js` | Tageslimits, Lätti-Persönlichkeit, Strecken- und Punkte-Tabellen |
| `src/lib/firebase.js` | Zugriff auf Firebase (`get`, `put`, `post`, `mutate`) |
| `src/lib/gemini.js` | Anfragen an die KI |
| `src/lib/dossier.js` | Redaktions-Dossier je Fahrer (letztes Rennen, Zitate, Sticheleien, offene Themen) und das Gedächtnis dazu |
| `src/lib/cover.js` | Titelblatt-Bild der Top-News des Tages (Cloudflare Workers AI), Auslieferung des Bildes, täglicher Check |
| `src/lib/casino-core.js` | Roulette-/Blackjack-Regeln und Zufall |
| `src/lib/util.js`, `time.js` | kleine Hilfsfunktionen, Berliner Zeit |
| `src/cards/core.js`, `v3.js` | Sammelkarten: Seeds, Preise, Wahrscheinlichkeiten, Ziehung |
| `src/routes/interview.js` | `/chat`: Lätti führt das Interview (Zustände PRESSURE / PIVOT / WRAP, Dossier, Gedächtnis, Schlagzeile) |
| `src/routes/press.js` | `/story` `/answer` (Lätti) und gemeinsame Hilfen (Profil, Kontext, Auswertung von Antworten) |
| `src/lib/cover.js` | `/cover` (Titelblatt-Check von Hand) und `GET /cover/<Datum>` (das Bild, öffentlich) |
| `src/routes/garden.js` | `/claim` (Gießen) + Tagesklatsch |
| `src/routes/quiz.js` | `/quiz` |
| `src/routes/cards.js` | `/buy` `/melt` |
| `src/routes/casino.js` | `/roulette` `/blackjack` |
| `src/routes/lotto.js` | `/lotto` + automatische Ziehung per Cron |
| `src/routes/predict.js` | `/predict` |

**Wo ändere ich was?** Preise/Limits/Texte von Lätti: `src/config.js` bzw. `src/cards/core.js`. Wie streng/lang Interviews sind (`INTERVIEW`) und welches Bildmodell läuft (`IMAGE`): ebenfalls `src/config.js`. Spielregeln: die jeweilige Datei in `src/routes/`.

## Geheimnisse (nicht im Code!)

Im Cloudflare-Dashboard unter *laetti-press -> Settings -> Variables and Secrets* als **Secret**:
`DRIVER_PINS`, `GEMINI_API_KEY`, `CASINO_KEY`. Die Datenbank-Adresse (`FIREBASE_DB_URL`) steht in `wrangler.jsonc`.
Secrets bleiben bei jedem Deploy erhalten.

## Wie kommt eine Änderung live? (Single Source of Truth)

**Der Code in diesem Ordner auf GitHub ist die einzige Wahrheit.** Im Cloudflare-Dashboard wird der Code nie mehr bearbeitet
(sonst würde die nächste Änderung von GitHub es überschreiben).

1. Datei in `worker/` auf GitHub ändern (Stift-Symbol) und speichern ("Commit").
2. Die Aktion "Worker deployen" (Reiter *Actions*) lädt den Worker automatisch zu Cloudflare hoch (ca. 1 Minute).
3. Fertig. Fehler? *Actions -> Worker deployen* öffnen, dort steht der Grund.

### Einmalige Einrichtung (2 GitHub-Secrets)
GitHub-Repo -> *Settings -> Secrets and variables -> Actions -> New repository secret*:
- `CLOUDFLARE_ACCOUNT_ID`: steht in der Dashboard-Adresse direkt nach `dash.cloudflare.com/`
- `CLOUDFLARE_API_TOKEN`: Cloudflare -> *Profil -> API-Tokens -> Token erstellen* -> Vorlage **"Edit Cloudflare Workers"**

### Zurück zur alten Version (Notbremse)
Cloudflare -> *laetti-press -> Deployments* -> ältere Version wählen -> *Rollback*.

## Testen ohne Risiko
Der Worker wurde gegen den alten Stand getestet: gleiche Anfragen (Gießen, Quiz, Karten, Casino, Lotto, Predict, Chat, Cron)
liefern in Antworten und Datenbank exakt dieselben Ergebnisse.

## Lätti-Interview und Titelblatt (neu)

- **Ablauf:** Der Fahrer startet im Tab "Lätti" ein Interview. Der Worker baut bei jeder Nachricht ein Dossier und legt fest, welcher Zustand erlaubt ist:
  `PRESSURE` (nachbohren), `PIVOT` (Themenwechsel nach ca. 2 Antworten zum selben Thema), `WRAP` (Abschluss nach 4-5 Antworten, mit Schlagzeile).
  Die Zahlen stehen in `INTERVIEW` in `src/config.js`. Mit `privat:` am Nachrichtenanfang wird nichts gemerkt oder veröffentlicht.
- **Gedächtnis:** Versprechen/Ausreden landen in `press/dossier/<Fahrer>/quotes`, Sticheleien über andere Fahrer in `press/dossier/<Ziel>/beef`.
- **Titelblatt:** Pro Tag wird nur für die wichtigste Interview-Schlagzeile ein Bild erzeugt (sofort ab `IMAGE.HIGH_PRIO`, sonst beim täglichen Check ab 21 Uhr).
  Das Bild enthält keinen Text; die Website legt die deutsche Schlagzeile per HTML/CSS darüber.
- **Einmalig nötig:** In `wrangler.jsonc` steht die Bindung `"ai"` (Workers AI). Sie braucht keinen Key. Falls "Worker deployen" wegen dieser Bindung rot wird:
  Cloudflare -> API-Token -> Berechtigung *Workers AI* ergänzen.
- **Testen:** `/cover` per POST (Fahrer + PIN) löst den täglichen Check von Hand aus (max. 3x pro Tag und Fahrer).
- **Bild-Prompt:** Für das Bild schreibt eine eigene KI-Anfrage ("Bildredakteurin", `scenePrompt` in `src/lib/cover.js`) aus Schlagzeile, Artikeltext und Fakten (Strecke, Teamfarben) eine Szene. Was dem Bildmodell wirklich geschickt wurde, steht zum Nachlesen in `press/cover/<Datum>/imagePromptFinal`.
- **Lätti-Wissen:** Das Dossier enthält jetzt auch `season` (WM-Stand), `season_form` (letzte 6 Rennen) und `head_to_head` (Bilanz gegen Teamkollege und andere Menschen), damit Vergleiche und Trends belegt sind.
- **Quiz-Zeit:** Pro Fragenart in `QUIZ_SECONDS` (`src/routes/quiz.js`): Presse-Meldungen 20 Sekunden, alles andere 10.
- **Fällt Workers AI aus,** zeigt die Seite das Titelblatt mit Teamfarbe statt Bild; die Schlagzeile bleibt.
