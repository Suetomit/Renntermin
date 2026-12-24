# Lokales Telemetrie-Skript

Liest die UDP-Daten von F1 25 und schickt sie live zu Firebase (Website, Tab "Live") und nach Quali und Rennen ins Archiv.

## Starten
Doppelklick auf `Telemetry.bat`. Die Datei prüft Python, das Paket `firebase-admin` und den Schlüssel und erklärt Fehler auf Deutsch.

## Dateien
| Datei | Aufgabe |
|---|---|
| `Telemetry.bat` | Startet alles, prüft die Voraussetzungen |
| `config.py` | **Hier änderst du** Port, IP, Firebase-Adresse, Live-Takt, Schalter |
| `tables.py` | Übersetzung Zahlencodes -> Namen (Reifen, Teams, Strafen) |
| `f1_telemetry.py` | Das eigentliche Programm (Pakete lesen, Anzeige, Firebase) |
| `auswertung.py` | Rechnet Ergebnisse aus und ordnet Fahrer den Autos zu |
| `serviceAccountKey.json` | Geheimer Firebase-Schlüssel, **nur lokal, nie auf GitHub** (steht in `.gitignore`) |

## Im Spiel einstellen
Einstellungen -> Telemetrie: UDP-Telemetrie **An**, UDP-Format **2024**, IP **127.0.0.1**, Port **20777**.

## Was gespeichert wird
| Firebase-Pfad | Inhalt |
|---|---|
| `liveTiming` | Live-Tabelle, Karte, Ticker |
| `telemetryArchive/<Nr>` | Reifenstints, Boxenstopps, beste Runden, Strafen-Anzahl |
| `telemetryArchive/<Nr>/ergebnis` | Platz, Quali-Abstand, schnellste Runde (Format wie `raceResults`) |
| `telemetryArchive/<Nr>/quali` | Qualifying (bei Q1/Q2/Q3 zusammengefasst) |
| `telemetryDetails/<Nr>/rennen` und `/quali_<Art>` | Jede Runde mit Sektoren, Position, Reifen; Strafen mit Grund; Boxengasse |

## Am Renntag
- Das Skript **vor der Quali** starten und bis nach dem Rennen laufen lassen.
- Nach dem Rennen den Ergebnisbildschirm ein paar Sekunden offen lassen, bis im Terminal `Rennen #… übertragen (final)` steht.
- Alle Fahrer sollten ihren **Online-Namen sichtbar** schalten. Teilen sich zwei ein Team und beide sind versteckt,
  werden sie als `Unbekannt (Team Startnummer)` gespeichert (es wird nicht geraten).
