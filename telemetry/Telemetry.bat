@echo off
rem ==========================================================================
rem  Telemetry.bat - startet das F1-Telemetrie-Skript (Doppelklick genuegt)
rem ==========================================================================
rem  Was passiert: Python startet f1_telemetry.py. Das Skript liest die UDP-Daten von F1 25
rem  und schickt sie live an Firebase (Website, Tab "Live").
rem  Einstellungen (Port, Adressen) stehen in config.py, NICHT hier.
rem  Hinweis: In dieser Datei stehen absichtlich keine Umlaute (ae/oe/ue), damit sie auf jedem Windows funktioniert.
rem ==========================================================================
setlocal
cd /d "%~dp0"
chcp 65001 >nul
set PYTHONUTF8=1
title F1 Telemetrie - Gurkensoehne Cup

echo.
echo  === F1 Telemetrie - Gurkensoehne Cup ===
echo.

rem --- 1) Python suchen ---
set "PY="
where python >nul 2>nul && set "PY=python"
if not defined PY ( where py >nul 2>nul && set "PY=py" )
if not defined PY (
  echo  [FEHLER] Python wurde nicht gefunden.
  echo  Loesung: Python von https://www.python.org/downloads/ installieren.
  echo  Ganz wichtig: Beim Installieren den Haken "Add python.exe to PATH" setzen.
  goto :ende
)

rem --- 2) Skript vorhanden? ---
if not exist "f1_telemetry.py" (
  echo  [FEHLER] f1_telemetry.py liegt nicht im selben Ordner wie diese Datei:
  echo  %~dp0
  goto :ende
)

if not exist "auswertung.py" (
  echo  [FEHLER] auswertung.py fehlt. Sie gehoert in denselben Ordner wie f1_telemetry.py:
  echo  %~dp0
  goto :ende
)

rem --- 3) Firebase-Paket vorhanden? ---
%PY% -c "import firebase_admin" >nul 2>nul
if errorlevel 1 (
  echo  [HINWEIS] Das Python-Paket "firebase-admin" fehlt. Ohne dieses Paket gibt es keine Live-Anzeige auf der Website.
  choice /c JN /m "  Jetzt installieren? (J = Ja, N = Nein)"
  if errorlevel 2 goto :schluessel
  %PY% -m pip install firebase-admin
  if errorlevel 1 (
    echo  [FEHLER] Die Installation hat nicht geklappt. Internetverbindung pruefen und nochmal versuchen.
    goto :ende
  )
)

rem --- 4) Schluessel vorhanden? ---
:schluessel
if not exist "serviceAccountKey.json" (
  echo  [HINWEIS] Die Datei serviceAccountKey.json fehlt in diesem Ordner:
  echo  %~dp0
  echo  Ohne sie laeuft das Skript nur im Terminal, die Website bekommt keine Live-Daten.
  echo  Datei holen: Firebase-Konsole - Projekteinstellungen - Dienstkonten - Neuen privaten Schluessel generieren.
  choice /c JN /m "  Trotzdem starten? (J = Ja, N = Nein)"
  if errorlevel 2 goto :ende
)

rem --- 5) Starten ---
echo.
echo  Starte Telemetrie. Beenden mit Strg+C. Im Spiel: Telemetrie AN, Format 2024, Port siehe config.py.
echo.
%PY% f1_telemetry.py
if errorlevel 1 (
  echo.
  echo  [FEHLER] Das Skript wurde mit einem Fehler beendet (siehe Meldung oben).
)

:ende
echo.
pause
endlocal
