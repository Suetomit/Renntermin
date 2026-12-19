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
| `src/lib/casino-core.js` | Roulette-/Blackjack-Regeln und Zufall |
| `src/lib/util.js`, `time.js` | kleine Hilfsfunktionen, Berliner Zeit |
| `src/cards/core.js`, `v3.js` | Sammelkarten: Seeds, Preise, Wahrscheinlichkeiten, Ziehung |
| `src/routes/press.js` | `/chat` `/story` `/answer` (Lätti) |
| `src/routes/garden.js` | `/claim` (Gießen) + Tagesklatsch |
| `src/routes/quiz.js` | `/quiz` |
| `src/routes/cards.js` | `/buy` `/melt` |
| `src/routes/casino.js` | `/roulette` `/blackjack` |
| `src/routes/lotto.js` | `/lotto` + automatische Ziehung per Cron |
| `src/routes/predict.js` | `/predict` |

**Wo ändere ich was?** Preise/Limits/Texte von Lätti: `src/config.js` bzw. `src/cards/core.js`. Spielregeln: die jeweilige Datei in `src/routes/`.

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
