# Lokales Telemetrie-Skript

Liest die UDP-Daten von F1 25 und schickt sie live zu Firebase (Website, Tab "Live") und nach dem Rennen ins Archiv.

## Starten
Doppelklick auf `Telemetry.bat`. Die Datei prüft Python, das Paket `firebase-admin` und den Schlüssel und erklärt Fehler auf Deutsch.

## Dateien
| Datei | Aufgabe |
|---|---|
| `Telemetry.bat` | Startet alles, prüft die Voraussetzungen |
| `config.py` | **Hier änderst du** Port, IP, Firebase-Adresse, Live-Takt, Schalter |
| `tables.py` | Übersetzung Zahlencodes -> Namen (Reifen, Teams, Strafen) |
| `f1_telemetry.py` | Das eigentliche Programm |
| `serviceAccountKey.json` | Geheimer Firebase-Schlüssel, **nur lokal, nie auf GitHub** (steht in `.gitignore`) |

## Im Spiel einstellen
Einstellungen -> Telemetrie: UDP-Telemetrie **An**, UDP-Format **2024**, IP **127.0.0.1**, Port **20777**.
