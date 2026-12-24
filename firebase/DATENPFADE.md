# Firebase-Datenpfade: Wer schreibt, wer liest?

Firebase Realtime Database `gurkensohne-cup` (europe-west1) ist die gemeinsame Ablage aller 4 Systeme.
Diese Liste ist aus dem Code abgeleitet. **Pfade nie umbenennen**, sonst brechen Website, Worker, Bots und Telemetrie-Skript.

| Pfad | Schreibt | Liest |
|---|---|---|
| `renntermin` (`persons`, `confirmed` = Liste aller Termine, `confirmedDate`, `confirmedStart`, `confirmedEnd` = erster Termin) | Website, Admin, discord-reminder-bot | Website, beide Discord-Bots |
| `availabilityDeclined/<Name>` ("Kann nicht") | Website | Website, discord-reminder-bot |
| `reminderBot/…`, `discordBot/…` | je der eigene Bot (merkt sich seinen Stand) | derselbe Bot |
| `raceResults/<Nr>/<Fahrer>` (`pos`, `qualGap`, `fastestLap`) | Admin (Ergebnisse, Racenet-Import) | Website, Worker, Bots |
| `raceStatus/<Nr>`, `currentRaceNumber` | Admin (Knopf "gefahren") | Website, Worker, Telemetrie-Skript |
| `driverRoster`, `raceCalendarCodes`, `currentSeason`, `seasons/<n>`, `siteSettings` | Admin | alle |
| `liveTiming` | Telemetrie-Skript | Website (Tab Live) |
| `telemetryArchive/<Nr>` | Telemetrie-Skript **und** Racenet-Import | Website, Worker, rivalry-bot |
| `telemetryArchive/<Nr>/ergebnis`, `…/quali`, `…/sprintQuali` | Telemetrie-Skript | noch niemand (Admin-Übernahme folgt) |
| `telemetryDetails/<Nr>/…` (alle Runden, Strafen, Boxengasse) | Telemetrie-Skript | noch niemand (Website folgt) |
| `trackRecords/<Code>` | Website (`syncRecords`), Admin (löschen) | Website, Worker |
| `rivalries`, `rivalryNews` | rivalry-bot, Admin | Website, Worker, press-bot |
| `press/rivalryRequests` | Worker | rivalry-bot |
| `press/news`, `press/questions`, `press/profiles`, `press/chats/<Fahrer>` | Worker (`questions` auch press-bot; News jetzt auch als `source: 'interview-wrap'` mit `prio`) | Website |
| `press/state` | press-bot | press-bot |
| `press/session/<Fahrer>` | nur Worker | Website (Tab Lätti: läuft das Interview, Runde x von 5) |
| `press/dossier/<Fahrer>/quotes`, `…/beef`, `…/done` | nur Worker | Worker (Gedächtnis von Lätti: Versprechen/Ausreden, Sticheleien anderer Fahrer, besprochene Themen) |
| `press/cover/<Datum>` | nur Worker | Website (Titelblatt: Schlagzeile, Team, Status, Bild-Adresse) |
| `press/coverImages/<Datum>` | nur Worker | Worker (Bild als Base64, ausgeliefert über `GET /cover/<Datum>`; die letzten 14 bleiben) |
| `press/garden/<Fahrer>`, `press/daily/<Datum>`, `press/cardDefs`, `press/casino/…`, `press/lotto/…`, `press/predict/…`, `press/predictBoard/…`, `press/usage/…` | nur Worker | Website (Tipps/Scheine/Karten-Zustand nur verschlüsselt bzw. über den Worker) |

## Aktueller Stand der Regeln
`firebase/database.rules.json` ist eine Kopie der Regeln aus der Firebase-Konsole: **alles offen** (jeder darf lesen und schreiben).
Das Sperren ist ein eigener, späterer Schritt, weil dann Worker, Bots und Website angepasst werden müssen
(Worker: Secret `FIREBASE_SERVICE_ACCOUNT` setzen; Bots `event`, `reminder`, `press` melden sich noch ohne Login an).
