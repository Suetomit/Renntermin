"""
f1_telemetry.py - F1 25 UDP-Telemetrie -> Terminal-Dashboard + Live-Daten für die Website
==========================================================================================
Gehört zum lokalen Teil (System 4 von 4) des Gurkensöhne-Cup-Projekts.

So spielen die 4 Systeme zusammen:
  1. Das Spiel (F1 25) schickt ständig UDP-Pakete an diesen PC (Port siehe config.py).
  2. DIESES Skript liest die Pakete, zeigt eine Tabelle im Terminal und schickt alle 0,5 Sekunden den Stand
     per Firebase-Schlüssel an die Datenbank:
        /liveTiming                  Live-Tabelle, Karte, Ticker (die Website zeigt das im Tab "Live")
        /telemetryArchive/<Rennnr.>  Archiv nach dem Rennen: Reifenstrategien, Boxenstopps, beste Runden, Strafen
  3. Die Website (GitHub Pages) liest Firebase und zeigt alles an. Der Cloudflare-Worker und die Discord-Bots
     sind an diesem Skript nicht beteiligt.
  4. Gelesen wird aus Firebase: /currentRaceNumber (welches Rennen läuft?) und /driverRoster (wer fährt für welches Team?).

Gestartet wird es mit Telemetry.bat (Doppelklick). Einstellungen: config.py, Übersetzungstabellen: tables.py.

Ingame-UDP-Format muss auf "2024" stehen -> es gilt die F1-24-UDP-Spezifikation
(EA-Doku sowie https://github.com/MacManley/f1-24-udp). Alle Paket-Layouts werden mit struct.Struct-Formaten
und benannten Feldern gelesen (nicht mit von Hand gezählten Byte-Positionen).
Wichtige Positionen: m_playerCarIndex im Header Byte 27, Lap Data = Packet 2 mit je 57 Bytes,
Participants = je 60 Bytes, Event-Code beginnt bei Byte 29 (Header ist genau 29 Bytes lang).
"""

import socket
import struct
import os
import sys
import time
from collections import namedtuple

from config import (UDP_IP, UDP_PORT, RECV_BUFFER_BYTES, FIREBASE_ENABLED, FIREBASE_CRED_PATH, FIREBASE_DB_URL,
                    LIVE_PUSH_INTERVAL, RACE_SESSION_TYPES, ARCHIVE_ONLY_RACE, DEFAULT_HUMAN_TEAMS,
                    TRACK_TRACE_MIN_DIST, STALE_THRESHOLD_SECONDS)
from tables import TYRE_COMPOUNDS, TEAM_IDS, PENALTY_TYPES, INFRINGEMENT_TYPES

# Die Rennnummer wird beim Start aus Firebase (/currentRaceNumber) gelesen, siehe config.py. Notfalls fragt das Skript im Terminal nach.
RACE_NUMBER = None

live_ref = None
archive_ref = None
firebase_ready = False


def firebase_hint(fehler):
    """Übersetzt typische Firebase-Startfehler in eine Anleitung, die man ohne Programmierkenntnisse versteht."""
    if isinstance(fehler, ImportError):
        return "💡 Tipp: Das Python-Paket 'firebase-admin' fehlt. Im Terminal installieren mit:  pip install firebase-admin"
    if not os.path.exists(FIREBASE_CRED_PATH):
        return (f"💡 Tipp: Die Schlüsseldatei fehlt: {FIREBASE_CRED_PATH}\n"
                "   Firebase-Konsole -> Projekteinstellungen -> Dienstkonten -> 'Neuen privaten Schlüssel generieren',\n"
                "   Datei in 'serviceAccountKey.json' umbenennen und neben dieses Skript legen.")
    return "💡 Tipp: Internetverbindung prüfen. Ist die Schlüsseldatei beschädigt oder gehört sie zu einem anderen Firebase-Projekt, neu herunterladen."

if FIREBASE_ENABLED:
    try:
        import firebase_admin
        from firebase_admin import credentials, db
        cred = credentials.Certificate(FIREBASE_CRED_PATH)
        firebase_admin.initialize_app(cred, {'databaseURL': FIREBASE_DB_URL})

        try:
            fetched_num = db.reference('currentRaceNumber').get()
            if fetched_num is not None:
                RACE_NUMBER = int(fetched_num)
                print(f"ℹ️ Rennnummer automatisch aus Firebase geladen: #{RACE_NUMBER}")
        except Exception as e:
            print(f"⚠️ Konnte aktuelle Rennnummer nicht automatisch laden: {e}")

        if RACE_NUMBER is None:
            manual = input("Rennnummer nicht in Firebase gefunden - bitte manuell eingeben (siehe Rennkalender auf der Website): ").strip()
            RACE_NUMBER = int(manual) if manual else 1

        live_ref = db.reference('liveTiming')
        archive_ref = db.reference(f'telemetryArchive/{RACE_NUMBER}')
        firebase_ready = True
        print(f"✅ Firebase verbunden - Live-Übertragung aktiv (Rennen #{RACE_NUMBER}).")
    except Exception as e:
        print(f"⚠️ Firebase nicht verfügbar, läuft nur lokal im Terminal: {e}")
        print(firebase_hint(e))

if RACE_NUMBER is None:
    # Kompletter Firebase-Ausfall (FIREBASE_ENABLED=False oder Verbindungsfehler oben) ->
    # trotzdem eine Rennnummer brauchen wir für die spätere Terminal-Ausgabe/Referenz.
    manual = input("Rennnummer eingeben (siehe Rennkalender auf der Website): ").strip()
    RACE_NUMBER = int(manual) if manual else 1

sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
# Größerer Kernel-Empfangspuffer: in einer vollbesetzten Online-Lobby kommt
# spürbar mehr UDP-Datenvolumen an als solo. Der Standardpuffer des OS kann
# dann volllaufen, wenn die Verarbeitung/das Rendering mal kurz hinterherhinkt -
# das Betriebssystem verwirft dann stillschweigend Pakete.
try:
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, RECV_BUFFER_BYTES)
except OSError:
    pass
try:
    sock.bind((UDP_IP, UDP_PORT))
except OSError as e:
    print(f"❌ Der UDP-Port {UDP_PORT} konnte nicht geöffnet werden: {e}")
    print("💡 Tipp: Läuft das Skript schon in einem anderen Fenster (oder SimHub / eine andere Telemetrie-App auf demselben Port)? Das andere Programm beenden und neu starten.")
    sys.exit(1)
sock.setblocking(False)

# -------------------------------------------------------------------------
# PAKET-STRUKTUREN (F1 24 UDP-Format, little-endian, ungepackt)
# -------------------------------------------------------------------------

HEADER_FMT = '<HBBBBBQfIIBB'
HEADER_SIZE = struct.calcsize(HEADER_FMT)  # 29
Header = namedtuple('Header', [
    'packet_format', 'game_year', 'game_major', 'game_minor', 'packet_version',
    'packet_id', 'session_uid', 'session_time', 'frame_id', 'overall_frame_id',
    'player_car_index', 'secondary_player_car_index'
])

LAP_FMT = '<IIHBHBHBHBfffBBBBBBBBBBBBBBBHHBfB'
LAP_SIZE = struct.calcsize(LAP_FMT)  # 57
LapData = namedtuple('LapData', [
    'last_lap_ms', 'current_lap_ms',
    'sector1_ms', 'sector1_min', 'sector2_ms', 'sector2_min',
    'delta_front_ms', 'delta_front_min', 'delta_leader_ms', 'delta_leader_min',
    'lap_distance', 'total_distance', 'safety_car_delta',
    'car_position', 'current_lap_num', 'pit_status', 'num_pit_stops',
    'sector', 'current_lap_invalid', 'penalties', 'total_warnings',
    'corner_cutting_warnings', 'num_unserved_dt_pens', 'num_unserved_sg_pens',
    'grid_position', 'driver_status', 'result_status', 'pit_lane_timer_active',
    'pit_lane_time_ms', 'pit_stop_timer_ms', 'pit_stop_should_serve_pen',
    'speed_trap_fastest_speed', 'speed_trap_fastest_lap'
])

STATUS_FMT = '<BBBBBfffHHBBHBBBbfffBfffB'
STATUS_SIZE = struct.calcsize(STATUS_FMT)  # 55
CarStatus = namedtuple('CarStatus', [
    'traction_control', 'abs', 'fuel_mix', 'front_brake_bias', 'pit_limiter',
    'fuel_in_tank', 'fuel_capacity', 'fuel_remaining_laps', 'max_rpm', 'idle_rpm',
    'max_gears', 'drs_allowed', 'drs_activation_distance',
    'actual_tyre_compound', 'visual_tyre_compound', 'tyres_age_laps', 'fia_flags',
    'engine_power_ice', 'engine_power_mguk', 'ers_store_energy', 'ers_deploy_mode',
    'ers_harvested_mguk', 'ers_harvested_mguh', 'ers_deployed', 'network_paused'
])

PARTICIPANT_FMT = '<BBBBBBB48sBBHB'
PARTICIPANT_SIZE = struct.calcsize(PARTICIPANT_FMT)  # 60

NUM_CARS = 22

# Final-Classification-Paket (ID 8, F1-24-Layout): offizielle Reifenstints + beste Runde je Auto
FINAL_FMT = '<BBBBBBIdBBB8s8s8s'
FINAL_SIZE = struct.calcsize(FINAL_FMT)  # 45


# ---------------------------------------------------------------------
# TEAM-BASIERTER NAMENS-FALLBACK
# ---------------------------------------------------------------------
# Ist bei einem menschlichen Mitspieler der Anzeigename wegen Privatsphäre-
# Einstellungen leer, sendet das Spiel trotzdem IMMER die korrekte team_id -
# nur der Name fehlt. Da pro Saison jeder Liga-Mensch ein festes Team hat,
# können wir bei einem leeren Namen anhand des Teams zurückschließen, wer es
# sein muss (auch wenn 2 Menschen sich ein Team teilen, siehe Kommentar unten).
def load_human_team_map():
    """Lädt den Fahrer-Roster aus Firebase (driverRoster) und baut daraus eine
    Zuordnung Team-Name -> [racenet-Namen]. Fällt auf DEFAULT_HUMAN_TEAMS
    zurück, falls in Firebase noch kein Roster gespeichert wurde."""
    roster = DEFAULT_HUMAN_TEAMS
    if firebase_ready:
        try:
            raw = db.reference('driverRoster').get()
            if raw:
                entries = raw if isinstance(raw, list) else list(raw.values())
                humans = [e for e in entries if e and e.get('human') and e.get('racenet') and e.get('team')]
                if humans:
                    roster = humans
        except Exception as e:
            print(f"⚠️ Konnte driverRoster nicht laden, nutze Standard-Zuordnung: {e}")

    team_map = {}
    for entry in roster:
        team_map.setdefault(entry['team'], []).append(entry['racenet'])
    return team_map


def team_name_matches(short_name, full_name):
    """Vergleicht die kurze Team-Bezeichnung aus TEAM_IDS (z.B. 'RB', 'Sauber')
    mit dem vollen Team-Namen aus dem Website-Roster (z.B. 'Visa Cash App RB',
    'Kick Sauber') - per Teilstring-Vergleich, da die Kurzform immer im vollen
    Namen enthalten ist."""
    return short_name.lower() in full_name.lower()


HUMAN_TEAM_MAP = load_human_team_map()  # jetzt befüllen - Firebase-Verbindung steht zu diesem Zeitpunkt bereits (fest)
TEAM_FALLBACK_ASSIGNED = {}  # {team_full_name: set(racenet-Namen, die diese Session schon vergeben wurden)}


def resolve_hidden_human_name(team_id):
    """Sucht anhand der (immer korrekt übertragenen) team_id einen noch nicht
    zugeteilten Liga-Menschen aus HUMAN_TEAM_MAP. Bei 2 Menschen im selben Team
    (aktuell z.B. Visa Cash App RB) kann nicht zweifelsfrei unterschieden werden,
    WER von beiden ein bestimmtes Auto fährt, wenn BEIDE gleichzeitig einen
    versteckten Namen haben - in dem Fall wird der erste noch unvergebene
    Kandidat genommen (deterministisch nach Reihenfolge im Roster, aber ohne
    Garantie auf 100% Treffsicherheit in diesem Sonderfall)."""
    short_team_name = TEAM_IDS.get(team_id)
    if not short_team_name:
        return None
    for full_team_name, racenet_list in HUMAN_TEAM_MAP.items():
        if not team_name_matches(short_team_name, full_team_name):
            continue
        already_used = TEAM_FALLBACK_ASSIGNED.setdefault(full_team_name, set())
        for racenet in racenet_list:
            if racenet not in already_used:
                already_used.add(racenet)
                return racenet
    return None


# -------------------------------------------------------------------------
# STATE
# -------------------------------------------------------------------------

DRIVER_NAMES = {}
DRIVER_TEAM = {}
DRIVER_STATUS = {}      # resultStatus je Fahrzeug
LAP_INFO = {}            # letzte LapData je Fahrzeug (dict aus LapData._asdict())
CAR_STATUS = {}          # letzte CarStatus je Fahrzeug
LAST_SECTOR3 = {}        # {car_idx: sektor3_ms der letzten abgeschlossenen Runde}
STINTS = {}               # {car_idx: [ {compound, start_lap, end_lap}, ... ]}
CURRENT_STINT_COMPOUND = {}
PIT_STOP_PENDING = {}    # {car_idx: True} - wird gesetzt, sobald num_pit_stops hochzählt;
                          # von update_stint() konsumiert, um auch einen Wechsel auf den
                          # GLEICHEN Compound (z.B. Soft -> Soft) als Boxenstopp zu erkennen

PREV_PIT_STATUS = {}
PREV_LAPS = {}

latest_events = []
my_car_index = 0
last_render = 0
last_firebase_push = 0
fastest_lap_overall = None   # {'driver': str, 'lap_time_s': float, 'car_idx': int}
archive_pushed = False       # verhindert doppelten Archiv-Push bei mehreren CHQF-Events
last_error_msg = None         # letzte im Hauptloop aufgefangene Exception - für Diagnose im Terminal
last_error_count = 0          # wie oft dieser Fehler seit dem letzten Auftreten schon kam
PENALTY_COUNT = {}            # {car_idx: Anzahl echter Strafen (Zeit, Drive-Through, Stop-Go, Startplatz, DSQ)}
FINAL_DATA = {}               # offizielle Daten aus dem Final-Classification-Paket (ID 8)
SESSION_TYPE = 0              # aus Session-Paket (ID 1): 15-17 = Rennen
TOTAL_LAPS = 0                # aus Session-Paket (ID 1) - Gesamtrundenzahl des Rennens
PREV_PIT_STOPS = {}            # {car_idx: letzter bekannter num_pit_stops-Wert}

# ---------------------------------------------------------------------
# LIVE MAP: x/z-Weltkoordinaten aller Autos (Packet ID 0, Motion Data).
# y ist bei F1 die Höhe (vertikal) und wird für die Top-Down-Karte nicht
# gebraucht - x/z bilden die horizontale Ebene. Es gibt KEINE festen
# Kartengrenzen pro Strecke im Skript (unterschiedliche Streckenmaße!) -
# stattdessen wachsen MAP_BOUNDS während der Session mit jeder neuen
# Position mit, und die Website normalisiert clientseitig relativ dazu.
CAR_POSITIONS = {}   # {car_idx: {'x':float, 'z':float}}
MAP_BOUNDS = {'minX': None, 'maxX': None, 'minZ': None, 'maxZ': None}

# Streckenumriss: wird aus der Ideallinie des EIGENEN Autos (my_car_index) in
# Runde 1 aufgezeichnet - einfacher und zuverlässiger als z.B. "den aktuellen
# Führenden" zu verfolgen, da sich das während Runde 1 noch ändern kann.
# Punkte werden nur bei ausreichendem Abstand zum letzten Punkt gespeichert
# (sonst unnötig viele fast identische Punkte bei langsamer Fahrt/Stillstand).
# Nach Rundenwechsel 1 -> 2 wird die Aufzeichnung eingefroren (TRACK_TRACE_DONE).
TRACK_TRACE = []
TRACK_TRACE_DONE = False

# ---------------------------------------------------------------------
# SESSION-WECHSEL-ERKENNUNG
# ---------------------------------------------------------------------
# Jede Session (Training/Quali/Rennen) hat eine eigene session_uid im UDP-
# Header. Läuft das Skript durchgehend von der Quali ins Rennen weiter (ohne
# Strg+C + Neustart), würde ohne diese Erkennung z.B. STINTS Reifenwechsel aus
# der Quali fälschlich mit ins Rennarchiv übernehmen. Bei einem Wechsel der
# session_uid wird darum automatisch der komplette rundenspezifische Zustand
# zurückgesetzt - ein manueller Neustart ist dann nicht mehr zwingend nötig.
CURRENT_SESSION_UID = None

# ---------------------------------------------------------------------
# "VERLASSEN"-ERKENNUNG
# ---------------------------------------------------------------------
# Verlässt ein Mitspieler die Session (Spiel beendet/Verbindung weg), sendet
# das Spiel dafür kein zuverlässiges Extra-Signal - der resultStatus bleibt
# oft einfach auf dem letzten bekannten Wert stehen und LapData für dieses
# Auto hört schlicht auf, sich zu aktualisieren. Wir merken uns darum den
# Zeitpunkt der letzten LapData-Aktualisierung je Auto und werten es nach
# STALE_THRESHOLD_SECONDS ohne neues Update als "verlassen".
LAST_SEEN = {}


def reset_session_state():
    """Setzt alle rundenspezifischen Zustände zurück (siehe Kommentar oben bei
    CURRENT_SESSION_UID). DRIVER_NAMES/DRIVER_TEAM bleiben bewusst erhalten -
    die aktualisieren sich ohnehin laufend über neue Participant-Pakete."""
    global DRIVER_STATUS, LAP_INFO, CAR_STATUS, LAST_SECTOR3, STINTS, CURRENT_STINT_COMPOUND
    global PIT_STOP_PENDING, PREV_PIT_STATUS, PREV_LAPS, PREV_PIT_STOPS
    global latest_events, fastest_lap_overall, archive_pushed, TOTAL_LAPS, FINAL_DATA, PENALTY_COUNT
    global CAR_POSITIONS, MAP_BOUNDS, TRACK_TRACE, TRACK_TRACE_DONE, LAST_SEEN
    DRIVER_STATUS = {}
    LAP_INFO = {}
    CAR_STATUS = {}
    LAST_SECTOR3 = {}
    STINTS = {}
    CURRENT_STINT_COMPOUND = {}
    PIT_STOP_PENDING = {}
    PREV_PIT_STATUS = {}
    PREV_LAPS = {}
    PREV_PIT_STOPS = {}
    latest_events = []
    fastest_lap_overall = None
    archive_pushed = False
    TOTAL_LAPS = 0
    FINAL_DATA = {}
    PENALTY_COUNT = {}
    CAR_POSITIONS = {}
    MAP_BOUNDS = {'minX': None, 'maxX': None, 'minZ': None, 'maxZ': None}
    TRACK_TRACE = []
    TRACK_TRACE_DONE = False
    LAST_SEEN = {}
    print("🔄 Neue Session erkannt (z.B. Wechsel Quali -> Rennen) - Strategie-/Karten-Tracking wurde zurückgesetzt.")


def update_map_bounds(x, z):
    if MAP_BOUNDS['minX'] is None or x < MAP_BOUNDS['minX']: MAP_BOUNDS['minX'] = x
    if MAP_BOUNDS['maxX'] is None or x > MAP_BOUNDS['maxX']: MAP_BOUNDS['maxX'] = x
    if MAP_BOUNDS['minZ'] is None or z < MAP_BOUNDS['minZ']: MAP_BOUNDS['minZ'] = z
    if MAP_BOUNDS['maxZ'] is None or z > MAP_BOUNDS['maxZ']: MAP_BOUNDS['maxZ'] = z


def record_track_trace_point(x, z):
    global TRACK_TRACE_DONE
    if TRACK_TRACE_DONE:
        return
    if TRACK_TRACE:
        last = TRACK_TRACE[-1]
        if ((x - last[0]) ** 2 + (z - last[1]) ** 2) ** 0.5 < TRACK_TRACE_MIN_DIST:
            return
    TRACK_TRACE.append([round(x, 1), round(z, 1)])




def sanitize_firebase_key(key):
    """Firebase-Realtime-Database-Schlüssel dürfen die Zeichen . # $ [ ] / nicht
    enthalten. Kommt für ein Auto kein echter Name vom Spiel an (leere KI-Plätze
    im Zeitfahren, ODER ein Mitspieler mit versteckten Privatsphäre-Einstellungen,
    dessen Name das Spiel gar nicht erst überträgt), greift der Fallback
    "Auto #N" - dessen '#' sonst den KOMPLETTEN Archiv-Push zum Scheitern
    bringt (nicht nur für dieses eine Auto, sondern für die gesamte Payload,
    da Firebase den ganzen Schreibvorgang bei einem einzigen ungültigen
    Schlüssel ablehnt). Ersetzt verbotene Zeichen defensiv durch '_' - auch
    für den Fall, dass ein echter Spielername selbst eines dieser Zeichen
    enthält."""
    result = key
    for ch in ('.', '#', '$', '[', ']', '/'):
        result = result.replace(ch, '_')
    return result


def tyre_name(code):
    return TYRE_COMPOUNDS.get(code, f"?{code}")


def fmt_time_ms(total_ms):
    """Formatiert Millisekunden als M:SS.mmm oder SS.mmm"""
    if total_ms is None or total_ms <= 0:
        return "-.---"
    minutes = total_ms // 60000
    rest = total_ms % 60000
    secs = rest // 1000
    ms = rest % 1000
    if minutes > 0:
        return f"{minutes}:{secs:02d}.{ms:03d}"
    return f"{secs:02d}.{ms:03d}"


def fmt_delta_ms(total_ms):
    """Formatiert ein Delta (Abstand) in Sekunden, z.B. +1.234"""
    if total_ms is None or total_ms == 0:
        return "-"
    secs = total_ms / 1000.0
    return f"+{secs:6.3f}"


def push_event(msg):
    global latest_events
    latest_events.append(msg)
    latest_events = latest_events[-10:]


def update_stint(car_idx, compound, current_lap):
    """Trackt Reifenstints pro Fahrer für die Strategie-Anzeige.
    Nutzt PIT_STOP_PENDING (gesetzt im LapData-Handler anhand von num_pit_stops),
    damit auch ein Wechsel auf den GLEICHEN Compound (Soft -> Soft) als neuer
    Stint erkannt wird - ein reiner Compound-Vergleich würde das übersehen."""
    if car_idx not in STINTS:
        STINTS[car_idx] = []

    pit_stop_happened = PIT_STOP_PENDING.pop(car_idx, False)
    prev_compound = CURRENT_STINT_COMPOUND.get(car_idx)
    driver_name = DRIVER_NAMES.get(car_idx, f"Auto #{car_idx+1}")

    if prev_compound is None:
        # erster bekannter Reifen -> neuen Stint anlegen
        STINTS[car_idx].append({'compound': compound, 'start_lap': current_lap or 1, 'end_lap': current_lap or 1})
        CURRENT_STINT_COMPOUND[car_idx] = compound
    elif pit_stop_happened:
        # Boxenstopp erkannt -> IMMER neuen Stint, auch bei gleichem Compound
        if prev_compound == compound:
            push_event(f"🛞 {driver_name} wechselt auf frische {tyre_name(compound)}-Reifen (gleicher Compound, Runde {current_lap})")
        else:
            push_event(f"🛞 {driver_name} wechselt von {tyre_name(prev_compound)} auf {tyre_name(compound)} (Runde {current_lap})")
        STINTS[car_idx].append({'compound': compound, 'start_lap': current_lap or 1, 'end_lap': current_lap or 1})
        CURRENT_STINT_COMPOUND[car_idx] = compound
    elif prev_compound != compound:
        # Compound-Änderung ohne erkannten Boxenstopp (Sicherheitsnetz, z.B. bei
        # verpasstem LapData-Frame) -> ebenfalls als Wechsel werten
        push_event(f"🛞 {driver_name} wechselt von {tyre_name(prev_compound)} auf {tyre_name(compound)} (Runde {current_lap})")
        STINTS[car_idx].append({'compound': compound, 'start_lap': current_lap or 1, 'end_lap': current_lap or 1})
        CURRENT_STINT_COMPOUND[car_idx] = compound
    else:
        # gleicher Reifen, kein Boxenstopp -> Stint einfach verlängern
        if STINTS[car_idx]:
            STINTS[car_idx][-1]['end_lap'] = current_lap or STINTS[car_idx][-1]['end_lap']


def strategy_string(car_idx):
    stints = STINTS.get(car_idx, [])
    if not stints:
        return "-"
    parts = []
    for s in stints:
        parts.append(f"{tyre_name(s['compound'])}({s['start_lap']}-{s['end_lap']})")
    return " -> ".join(parts)


def push_live_state():
    """Gedrosselter Live-Push nach Firebase (/liveTiming) - wird alle
    LIVE_PUSH_INTERVAL Sekunden aufgerufen, nicht bei jedem UDP-Paket,
    um die RTDB-Schreiblimits nicht zu strapazieren."""
    if not firebase_ready or not LAP_INFO:
        return

    now = time.time()
    drivers_payload = {}
    for car_idx, lap in LAP_INFO.items():
        if lap.car_position <= 0 or lap.car_position > 22:
            continue  # ungenutzter Fahrzeug-Slot (z.B. #21/#22 bei <22 Fahrern) -> nicht anzeigen
        status = CAR_STATUS.get(car_idx)
        stints = [
            {'compound': tyre_name(s['compound']), 'start_lap': s['start_lap'], 'end_lap': s['end_lap']}
            for s in STINTS.get(car_idx, [])
        ]
        # Kein LapData-Update mehr seit STALE_THRESHOLD_SECONDS -> Mitspieler
        # hat die Session wahrscheinlich verlassen (Spiel/Verbindung beendet).
        # Das Spiel meldet das nicht zuverlässig über resultStatus, darum hier
        # über die Zeit seit dem letzten Update erkennen.
        is_stale = (now - LAST_SEEN.get(car_idx, now)) > STALE_THRESHOLD_SECONDS
        drivers_payload[str(car_idx)] = {
            'name': DRIVER_NAMES.get(car_idx, f"Auto #{car_idx+1}"),
            'pos': lap.car_position,
            'lap': lap.current_lap_num,
            'gapMs': lap.delta_front_min * 60000 + lap.delta_front_ms,
            'sector1Ms': lap.sector1_min * 60000 + lap.sector1_ms,
            'sector2Ms': lap.sector2_min * 60000 + lap.sector2_ms,
            'sector3Ms': LAST_SECTOR3.get(car_idx),
            'tyre': tyre_name(status.visual_tyre_compound) if status else None,
            'stints': stints,
            'pitStops': lap.num_pit_stops,
            'resultStatus': lap.result_status,
            'stale': is_stale,
        }

    positions_payload = {
        car_idx_str: {'x': round(CAR_POSITIONS[int(car_idx_str)]['x'], 1), 'z': round(CAR_POSITIONS[int(car_idx_str)]['z'], 1)}
        for car_idx_str in drivers_payload
        if int(car_idx_str) in CAR_POSITIONS and not drivers_payload[car_idx_str]['stale']
    }

    payload = {
        'sessionActive': True,
        'raceNumber': RACE_NUMBER,
        'lastUpdate': int(time.time() * 1000),
        'playerCarIndex': my_car_index,
        'drivers': drivers_payload,
        'ticker': latest_events[-10:],
        'mapPositions': positions_payload,
        'mapBounds': MAP_BOUNDS,
        'mapTrace': TRACK_TRACE,
    }
    try:
        live_ref.set(payload)
    except Exception as e:
        print(f"⚠️ Firebase Live-Push fehlgeschlagen: {e}")


def archive_ok():
    """Archiv nur für Rennen schreiben - Quali/Training würden sonst das Rennarchiv überschreiben."""
    return (not ARCHIVE_ONLY_RACE) or SESSION_TYPE in RACE_SESSION_TYPES


def push_archive():
    """Schreibt /telemetryArchive/{RACE_NUMBER}. Bevorzugt die offiziellen Daten aus dem
    Final-Classification-Paket (ID 8); ohne dieses Paket werden die live mitgeschnittenen
    Daten genutzt. Ein Archiv mit offiziellen Daten wird nie durch schlechtere Live-Daten
    überschrieben (z.B. wenn nach dem Rennen eine neue Session erkannt und der Live-Zustand
    zurückgesetzt wird)."""
    if not firebase_ready or not archive_ok():
        return
    use_final = bool(FINAL_DATA)
    if not use_final:
        try:
            existing = archive_ref.get()
            if existing and existing.get('source') == 'final':
                print("ℹ️ Archiv mit offiziellen Daten existiert bereits - Live-Daten werden nicht darüber geschrieben.")
                return
        except Exception as e:
            print(f"⚠️ Konnte vorhandenes Archiv nicht prüfen: {e}")

    strategies_payload = {}
    pitstops_payload = {}
    bestlaps_payload = {}
    penalties_payload = {}
    fastest = None
    for car_idx in LAP_INFO:
        fd = FINAL_DATA.get(car_idx) if use_final else None
        if not fd and LAP_INFO[car_idx].car_position <= 0:
            continue  # ungenutzter Fahrzeug-Slot
        name = DRIVER_NAMES.get(car_idx, f"Auto #{car_idx+1}")
        safe_name = sanitize_firebase_key(name)
        if fd:
            stints = fd['stints']
            pitstops_payload[safe_name] = fd['pit_stops']
            if fd['best_ms'] > 0:
                bestlaps_payload[safe_name] = fd['best_ms'] / 1000
            if fd['best_ms'] > 0 and (fastest is None or fd['best_ms'] / 1000 < fastest['lap_time_s']):
                fastest = {'driver': name, 'lap_time_s': fd['best_ms'] / 1000, 'car_idx': car_idx}
        else:
            stints = STINTS.get(car_idx, [])
            pitstops_payload[safe_name] = LAP_INFO[car_idx].num_pit_stops
        # Compound-Codes (z.B. 16) in lesbare Namen (z.B. "SOFT") übersetzen
        strategies_payload[safe_name] = [{**st, 'compound': tyre_name(st['compound'])} for st in stints]
        penalties_payload[safe_name] = PENALTY_COUNT.get(car_idx, 0)

    payload = {
        'raceNumber': RACE_NUMBER,
        'completedAt': int(time.time() * 1000),
        'source': 'final' if use_final else 'live',
        'fastestLap': fastest if (use_final and fastest) else fastest_lap_overall,
        'strategies': strategies_payload,
        'pitStops': pitstops_payload,
        'bestLaps': bestlaps_payload,
        'penalties': penalties_payload,
    }
    try:
        archive_ref.set(payload)
        print(f"✅ Archiv für Rennen #{RACE_NUMBER} nach Firebase übertragen ({payload['source']}).")
    except Exception as e:
        print(f"⚠️ Firebase Archiv-Push fehlgeschlagen: {e}")


print(f"🚀 F1 25 Telemetrie-Diagnose (UDP-Format 2024) gestartet auf Port {UDP_PORT}...")


def mark_session_inactive():
    global archive_pushed
    # Sicherheitsnetz: falls weder CHQF (Zielflagge) noch SEND (Session-Ende)
    # den Archiv-Push ausgelöst haben (z.B. bei einem Testlauf ohne echtes
    # Rennende), trotzdem einmal die gesammelten Daten sichern.
    if firebase_ready and not archive_pushed and LAP_INFO:
        push_archive()
        archive_pushed = True

    # Finaler Zwangs-Push: der reguläre Live-Push ist auf LIVE_PUSH_INTERVAL
    # gedrosselt - Events, die kurz vor dem Beenden (Strg+C) auftreten (z.B.
    # eine allerletzte "schnellste Runde"), könnten sonst nie nach Firebase
    # gelangen, weil der nächste getaktete Push nicht mehr stattfindet.
    if firebase_ready:
        push_live_state()

    if firebase_ready and live_ref is not None:
        try:
            live_ref.update({'sessionActive': False})
            print("ℹ️ sessionActive=false nach Firebase geschrieben (Live-Anzeige auf der Website geht aus).")
        except Exception as e:
            print(f"⚠️ Konnte sessionActive nicht zurücksetzen: {e}")


try:
    while True:
        packets_drained = 0
        try:
            # Alle aktuell im Socket-Puffer wartenden Pakete in einem Rutsch abholen,
            # statt nur eines pro Schleifendurchlauf: in einer vollbesetzten Online-
            # Lobby kommen deutlich mehr Pakete/Sekunde an als solo. Wird nur EIN
            # Paket pro Durchlauf gelesen, während Rendering (os.system('cls')) und
            # der 10ms-Sleep Zeit kosten, staut sich der Kernel-Empfangspuffer auf -
            # das äußert sich genau als "kurz flüssig, dann Ruckler/Sprünge" (Timing)
            # bzw. als fehlende/verzögerte Packet-ID-7-Updates (Strategie), weil
            # Pakete verspätet oder (bei vollem Puffer) gar nicht mehr ankommen.
            while True:
                try:
                    data, _ = sock.recvfrom(2048)
                except BlockingIOError:
                    data = None
                    break
                packets_drained += 1
                if packets_drained > 300:
                    # Sicherheitsnetz gegen eine absurde Paketflut: nicht endlos im
                    # Leseloop hängen bleiben, sondern Firebase-Push/Rendering/Sleep
                    # trotzdem regelmäßig zum Zug kommen lassen.
                    break

                if data and len(data) >= HEADER_SIZE:
                    header = Header._make(struct.unpack_from(HEADER_FMT, data, 0))
                    packet_id = header.packet_id
                    my_car_index = header.player_car_index

                    if CURRENT_SESSION_UID is not None and header.session_uid != CURRENT_SESSION_UID:
                        reset_session_state()
                    CURRENT_SESSION_UID = header.session_uid

                    # ---------------------------------------------------------
                    # PACKET ID 1: SESSION DATA - wir brauchen nur m_totalLaps,
                    # um zu wissen, wann die letzte Runde gefahren wird.
                    # Byte-Layout (fix, unabhängig von den variablen Arrays weiter
                    # hinten im Paket): weather(1) + trackTemp(1) + airTemp(1) + totalLaps(1)
                    # ---------------------------------------------------------
                    if packet_id == 1:
                        if len(data) >= HEADER_SIZE + 4:
                            total_laps = data[HEADER_SIZE + 3]
                            if total_laps > 0:
                                TOTAL_LAPS = total_laps
                        if len(data) >= HEADER_SIZE + 7:
                            SESSION_TYPE = data[HEADER_SIZE + 6]

                    # ---------------------------------------------------------
                    # PACKET ID 0: MOTION DATA (LiveMap) - x/z-Position jedes
                    # Autos merken und die beobachteten Kartengrenzen erweitern.
                    # ---------------------------------------------------------
                    elif packet_id == 0:
                        car_motion_size = 60
                        for i in range(NUM_CARS):
                            offset = HEADER_SIZE + (i * car_motion_size)
                            if len(data) >= offset + 12:
                                x, y, z = struct.unpack_from('<fff', data, offset)
                                if abs(x) > 0.001 or abs(z) > 0.001:
                                    CAR_POSITIONS[i] = {'x': x, 'z': z}
                                    # MAP_BOUNDS nur waehrend Runde 1 wachsen lassen, dann
                                    # zusammen mit TRACK_TRACE_DONE einfrieren. Vorher liefen
                                    # beide die GANZE Session ueber weiter (jedes Auto, jede
                                    # Runde) - faehrt irgendwer spaeter im Rennen nur wenig
                                    # weiter raus als bisher gesehen (Kerbs, Ausritt), wächst
                                    # die Bounding-Box, und die Website normalisiert ALLE
                                    # Positionen relativ dazu neu -> die komplette Karte springt
                                    # auf einen Schlag. Das erklaert das gemeldete "ruckelt
                                    # immer nach einer Runde": bis Rundenende 1 ist die Karte
                                    # noch nicht eingefroren, danach kommen genau diese
                                    # gelegentlichen Bounds-Sprünge.
                                    if not TRACK_TRACE_DONE:
                                        update_map_bounds(x, z)
                                    if i == my_car_index and not TRACK_TRACE_DONE:
                                        my_lap_info = LAP_INFO.get(my_car_index)
                                        if my_lap_info is not None:
                                            if my_lap_info.current_lap_num <= 1:
                                                record_track_trace_point(x, z)
                                            else:
                                                TRACK_TRACE_DONE = True

                    # ---------------------------------------------------------
                    # PACKET ID 2: LAP DATA  (Achtung: NICHT 1 - das ist Session!)
                    # ---------------------------------------------------------
                    elif packet_id == 2:
                        for i in range(NUM_CARS):
                            offset = HEADER_SIZE + (i * LAP_SIZE)
                            if len(data) < offset + LAP_SIZE:
                                continue
                            lap = LapData._make(struct.unpack_from(LAP_FMT, data, offset))
                            prev_lapdata = LAP_INFO.get(i)  # Frame VOR dem Überschreiben
                            LAP_INFO[i] = lap
                            LAST_SEEN[i] = time.time()

                            driver_name = DRIVER_NAMES.get(i, f"Auto #{i+1}")

                            # DNF / DSQ Event
                            prev_status = DRIVER_STATUS.get(i, 3)
                            if lap.result_status in (4, 5, 6) and prev_status not in (4, 5, 6):
                                reason = "AUSGESCHIEDEN (DNF)" if lap.result_status in (4, 6) else "DISQUALIFIZIERT (DSQ)"
                                push_event(f"💥 {driver_name} ist {reason}!")
                            DRIVER_STATUS[i] = lap.result_status

                            # Boxeneinfahrt
                            prev_pit = PREV_PIT_STATUS.get(i, 0)
                            if lap.pit_status == 1 and prev_pit == 0:
                                push_event(f"⚓ {driver_name} fährt in die Boxengasse")
                            PREV_PIT_STATUS[i] = lap.pit_status

                            # Boxenstopp abgeschlossen (num_pit_stops hochgezählt) - merken,
                            # damit update_stint() im CarStatus-Handler daraus einen neuen
                            # Stint macht, auch wenn der Compound gleich bleibt (Soft -> Soft).
                            prev_pit_stops = PREV_PIT_STOPS.get(i, lap.num_pit_stops)
                            if lap.num_pit_stops > prev_pit_stops:
                                PIT_STOP_PENDING[i] = True
                            PREV_PIT_STOPS[i] = lap.num_pit_stops

                            # Rundenwechsel + Sektor-3-Berechnung
                            # Sektor 3 steckt in keinem Feld von LapData - er lässt sich
                            # erst NACH Rundenende ableiten: Rundenzeit - Sektor1 - Sektor2.
                            # Dafür brauchen wir den Frame VOR dem Rundenwechsel, weil
                            # sector1/sector2 im neuen Frame schon auf die neue Runde
                            # zurückgesetzt sein können.
                            prev_lap_num = PREV_LAPS.get(i, lap.current_lap_num)
                            if lap.current_lap_num > prev_lap_num and prev_lap_num > 0:
                                # Ticker-Meldung nur beim Überfahren der Ziellinie in der
                                # LETZTEN Runde (Rennende), nicht bei jedem normalen Rundenwechsel.
                                if TOTAL_LAPS > 0 and prev_lap_num >= TOTAL_LAPS:
                                    push_event(f"🏁 {driver_name} überfährt die Ziellinie (Rennende, Runde {prev_lap_num}/{TOTAL_LAPS})")
                                if prev_lapdata is not None and lap.last_lap_ms > 0:
                                    s1_ms = prev_lapdata.sector1_min * 60000 + prev_lapdata.sector1_ms
                                    s2_ms = prev_lapdata.sector2_min * 60000 + prev_lapdata.sector2_ms
                                    s3_ms = lap.last_lap_ms - s1_ms - s2_ms
                                    if s3_ms > 0:
                                        LAST_SECTOR3[i] = s3_ms
                            PREV_LAPS[i] = lap.current_lap_num

                    # ---------------------------------------------------------
                    # PACKET ID 3: EVENT DATA (OVTK, FTLP, PENA, SC, Red Flag, ...)
                    # Achtung: Event-Code beginnt bei Byte 29 (Header ist exakt 29
                    # Bytes lang), nicht bei 28!
                    # ---------------------------------------------------------
                    elif packet_id == 3:
                        if len(data) >= HEADER_SIZE + 4:
                            code = data[HEADER_SIZE:HEADER_SIZE + 4].decode('ascii', errors='ignore')
                            details_off = HEADER_SIZE + 4  # = 33

                            if code == 'OVTK' and len(data) >= details_off + 2:
                                p1_idx, p2_idx = data[details_off], data[details_off + 1]
                                p1 = DRIVER_NAMES.get(p1_idx, f"Auto #{p1_idx+1}")
                                p2 = DRIVER_NAMES.get(p2_idx, f"Auto #{p2_idx+1}")
                                push_event(f"🔥 {p1} hat {p2} überholt!")

                            elif code == 'FTLP' and len(data) >= details_off + 5:
                                p_idx = data[details_off]
                                p = DRIVER_NAMES.get(p_idx, f"Auto #{p_idx+1}")
                                lap_time_str = ""
                                try:
                                    lap_time = struct.unpack_from('<f', data, details_off + 1)[0]
                                    if 50 < lap_time < 180:
                                        mins = int(lap_time // 60)
                                        secs = lap_time % 60
                                        lap_time_str = f" ({mins}:{secs:06.3f})"
                                        if fastest_lap_overall is None or lap_time < fastest_lap_overall['lap_time_s']:
                                            fastest_lap_overall = {'driver': p, 'lap_time_s': lap_time, 'car_idx': p_idx}
                                except Exception:
                                    pass
                                push_event(f"⚡ Schnellste Rennrunde: {p}{lap_time_str}")

                            elif code == 'PENA' and len(data) >= details_off + 7:
                                penalty_type = data[details_off]
                                infringement_type = data[details_off + 1]
                                vehicle_idx = data[details_off + 2]
                                # other_vehicle_idx = data[details_off + 3]  # aktuell ungenutzt
                                time_sec = data[details_off + 4]
                                lap_num = data[details_off + 5]
                                places_gained = data[details_off + 6]
                                p_name = DRIVER_NAMES.get(vehicle_idx, f"Auto #{vehicle_idx+1}")
                                if penalty_type in (0, 1, 2, 4, 6):
                                    PENALTY_COUNT[vehicle_idx] = PENALTY_COUNT.get(vehicle_idx, 0) + 1

                                reason = INFRINGEMENT_TYPES.get(infringement_type, "")
                                reason_str = f" ({reason})" if reason else ""

                                if penalty_type == 4:
                                    # Nur hier ist time_sec eine echte Zeitstrafe in Sekunden
                                    msg = f"⚠️ {p_name}: {time_sec}s Zeitstrafe{reason_str} (Runde {lap_num})"
                                elif penalty_type == 0:
                                    msg = f"⚠️ {p_name}: Drive-Through Strafe{reason_str}"
                                elif penalty_type == 1:
                                    msg = f"⚠️ {p_name}: Stop-and-Go Strafe{reason_str}"
                                elif penalty_type == 2:
                                    msg = f"⚠️ {p_name}: Startplatz-Strafe{reason_str}"
                                elif penalty_type == 5:
                                    msg = f"⚠️ {p_name}: Verwarnung{reason_str}"
                                elif penalty_type == 6:
                                    msg = f"🚫 {p_name}: Disqualifiziert{reason_str}"
                                elif penalty_type in (10, 11, 12, 13, 14, 15):
                                    msg = f"⚠️ {p_name}: Rundenzeit ungültig{reason_str} (Runde {lap_num})"
                                elif penalty_type == 16:
                                    msg = f"🏳️ {p_name}: Zurückgezogen{reason_str}"
                                else:
                                    label = PENALTY_TYPES.get(penalty_type, f"Strafe-Typ {penalty_type}")
                                    msg = f"⚠️ {p_name}: {label}{reason_str}"

                                if places_gained > 0:
                                    msg += f" [+{places_gained} Plätze durch Vergehen]"
                                push_event(msg)

                            elif code == 'SCAR' and len(data) >= details_off + 2:
                                sc_type, event_type = data[details_off], data[details_off + 1]
                                type_names = {0: "Kein Safety Car", 1: "Safety Car", 2: "Virtual Safety Car", 3: "Formation Lap SC"}
                                event_names = {0: "aktiviert", 1: "kehrt zurück", 2: "zurückgekehrt", 3: "Rennen wird fortgesetzt"}
                                push_event(f"🚨 {type_names.get(sc_type,'SC')}: {event_names.get(event_type,'?')}")
                            elif code == 'SPTP':
                                pass  # Speed Trap Record wird bewusst nicht im Ticker angezeigt
                            elif code == 'RDFL':
                                push_event("🚩 RED FLAG - RENNABBRUCH!")
                            elif code == 'DRSE':
                                push_event("🟢 DRS aktiviert")
                            elif code == 'DRSD':
                                push_event("🔴 DRS deaktiviert")
                            elif code == 'CHQF':
                                push_event("🏁🏁 ZIELFLAGGE! 🏁🏁")
                                if not archive_pushed:
                                    push_archive()
                                    archive_pushed = True
                            elif code == 'SEND':
                                # Session-Ende (z.B. nach Verlassen der Session, oder falls CHQF
                                # in dieser Session-Art nicht feuert, z.B. Training/Zeitfahren) ->
                                # zusätzlicher, zuverlässiger Trigger für den Archiv-Push.
                                if not archive_pushed and LAP_INFO:
                                    push_archive()
                                    archive_pushed = True

                    # ---------------------------------------------------------
                    # PACKET ID 8: FINAL CLASSIFICATION (kommt einmal am Sessionende)
                    # ---------------------------------------------------------
                    elif packet_id == 8:
                        # FINAL CLASSIFICATION: kommt einmal am Sessionende. Enthält die offiziellen
                        # Reifenstints (inkl. Endrunden) und die beste Runde jedes Autos - deutlich
                        # zuverlässiger als das Live-Mitschneiden.
                        if len(data) >= HEADER_SIZE + 1 + FINAL_SIZE:
                            n_cars = min(data[HEADER_SIZE], NUM_CARS)
                            final = {}
                            for i in range(n_cars):
                                off = HEADER_SIZE + 1 + i * FINAL_SIZE
                                if len(data) < off + FINAL_SIZE:
                                    break
                                (pos, n_laps, grid, pts, n_pits, res_status, best_ms, total_t, pen_t, n_pen,
                                 n_stints, actual, visual, end_laps) = struct.unpack_from(FINAL_FMT, data, off)
                                if pos <= 0:
                                    continue
                                stints = []
                                prev_end = 0
                                for k in range(min(n_stints, 8)):
                                    end_lap = end_laps[k]
                                    if k == n_stints - 1 and (end_lap == 0 or end_lap > 200):
                                        end_lap = n_laps  # letzter Stint endet mit dem Rennende
                                    stints.append({'compound': visual[k], 'start_lap': prev_end + 1, 'end_lap': end_lap})
                                    prev_end = end_lap
                                final[i] = {'best_ms': best_ms, 'stints': stints, 'pit_stops': n_pits}
                            if final:
                                FINAL_DATA = final
                                if archive_ok():
                                    push_event("🏁 Endergebnis empfangen - Archiv wird mit offiziellen Daten geschrieben")
                                    push_archive()
                                    archive_pushed = True
                    # ---------------------------------------------------------
                    # PACKET ID 4: PARTICIPANTS (Namen) - Größe 60 Bytes, nicht 56!
                    # ---------------------------------------------------------
                    elif packet_id == 4:
                        num_cars = data[HEADER_SIZE] if len(data) > HEADER_SIZE else NUM_CARS
                        base = HEADER_SIZE + 1
                        for i in range(min(num_cars, NUM_CARS)):
                            offset = base + (i * PARTICIPANT_SIZE)
                            if len(data) < offset + PARTICIPANT_SIZE:
                                continue
                            fields = struct.unpack_from(PARTICIPANT_FMT, data, offset)
                            is_ai, driver_id, network_id, team_id, my_team, race_number, nationality, raw_name, \
                                your_telemetry, show_online, tech_level, platform = fields

                            decoded = raw_name.split(b'\x00')[0].decode('utf-8', errors='ignore')
                            clean_name = "".join(c for c in decoded if c.isprintable()).strip()
                            if clean_name:
                                DRIVER_NAMES[i] = f"[KI] {clean_name}" if is_ai == 1 else clean_name
                            elif is_ai == 0 and i not in DRIVER_NAMES:
                                # Menschlicher Mitspieler, aber das Spiel liefert keinen Namen
                                # (Privatsphäre-Einstellungen verstecken ihn) - über die team_id
                                # (die IMMER korrekt ankommt) den passenden Liga-Fahrer zurückschließen.
                                # Nur EINMAL pro Auto versuchen (i not in DRIVER_NAMES) - das
                                # Participant-Paket kommt laufend erneut, resolve_hidden_human_name()
                                # würde sonst bei jedem Aufruf einen weiteren Team-Kandidaten
                                # "verbrauchen" und die Zuordnung durcheinanderbringen.
                                fallback_racenet = resolve_hidden_human_name(team_id)
                                if fallback_racenet:
                                    DRIVER_NAMES[i] = fallback_racenet
                            DRIVER_TEAM[i] = TEAM_IDS.get(team_id, f"Team {team_id}")

                    # ---------------------------------------------------------
                    # PACKET ID 7: CAR STATUS (Reifen, Strategie) - Größe 55 Bytes
                    # ---------------------------------------------------------
                    elif packet_id == 7:
                        for i in range(NUM_CARS):
                            offset = HEADER_SIZE + (i * STATUS_SIZE)
                            if len(data) < offset + STATUS_SIZE:
                                continue
                            status = CarStatus._make(struct.unpack_from(STATUS_FMT, data, offset))
                            CAR_STATUS[i] = status

                            lap_i = LAP_INFO.get(i)
                            if lap_i is None or lap_i.car_position <= 0:
                                continue  # ungenutzter Fahrzeug-Slot -> keine Strategie tracken
                            update_stint(i, status.visual_tyre_compound, lap_i.current_lap_num)

            if time.time() - last_firebase_push > LIVE_PUSH_INTERVAL:
                push_live_state()
                last_firebase_push = time.time()

            # -------------------------------------------------------------
            # Terminal-Ausgabe
            # -------------------------------------------------------------
            if time.time() - last_render > 0.5:
                os.system('cls' if os.name == 'nt' else 'clear')
                print("=" * 100)
                print(f"      F1 25 TELEMETRIE-DASHBOARD (Eigener Slot: #{my_car_index}) - UDP-Format 2024")
                print("=" * 100 + "\n")

                print(f"{'Pos':<4}{'Fahrer':<28}{'Rd':<4}{'Abstand':<10}{'Sektor1':<10}{'Sektor2':<10}{'S3(letzte Rd)':<15}{'Reifen':<9}{'Boxenst.':<9}")
                print("-" * 100)

                if LAP_INFO:
                    sorted_drivers = sorted(
                        ((i, l) for i, l in LAP_INFO.items() if 0 < l.car_position <= 22),
                        key=lambda x: x[1].car_position
                    )
                    for car_idx, lap in sorted_drivers[:22]:
                        name = DRIVER_NAMES.get(car_idx, f"Auto #{car_idx+1}")
                        label = f"DU> {name}" if car_idx == my_car_index else name

                        status_str = ""
                        if lap.result_status in (4, 6):
                            status_str = " [OUT]"
                        elif lap.result_status == 5:
                            status_str = " [DSQ]"

                        sector1 = fmt_time_ms(lap.sector1_min * 60000 + lap.sector1_ms) if (lap.sector1_ms or lap.sector1_min) else "-.---"
                        sector2 = fmt_time_ms(lap.sector2_min * 60000 + lap.sector2_ms) if (lap.sector2_ms or lap.sector2_min) else "-.---"
                        sector3 = fmt_time_ms(LAST_SECTOR3.get(car_idx))
                        gap = fmt_delta_ms(lap.delta_front_min * 60000 + lap.delta_front_ms)

                        status = CAR_STATUS.get(car_idx)
                        tyre = tyre_name(status.visual_tyre_compound) if status else "?"

                        print(f"P{lap.car_position:<3}{(label + status_str):<28}{lap.current_lap_num:<4}"
                              f"{gap:<10}{sector1:<10}{sector2:<10}{sector3:<15}{tyre:<9}{lap.num_pit_stops:<9}")
                else:
                    print("  (Warte auf Lap Data / Packet ID 2 ...)")

                print("\n🛞 REIFENSTRATEGIE:")
                if STINTS:
                    for car_idx in sorted(STINTS.keys(), key=lambda i: LAP_INFO[i].car_position if i in LAP_INFO else 99):
                        name = DRIVER_NAMES.get(car_idx, f"Auto #{car_idx+1}")
                        print(f"  {name:<26} {strategy_string(car_idx)}")
                else:
                    print("  (Warte auf Car-Status-Daten / Packet ID 7 ...)")

                print("\n📰 LIVE TICKER (Events & DNF):")
                if latest_events:
                    for ev in latest_events:
                        print(f"  > {ev}")
                else:
                    print("  (Keine Events bisher)")

                if last_error_msg:
                    print(f"\n⚠️ Letzter interner Fehler ({last_error_count}x): {last_error_msg}")

                print("\n" + "=" * 100)
                last_render = time.time()

            time.sleep(0.01)

        except Exception as e:
            # Wurde bisher komplett verschluckt (pass) - dadurch war z.B. nicht
            # erkennbar, WARUM die Strategie-Erfassung in der Online-Lobby
            # aussetzt. Jetzt wird der letzte Fehler gemerkt und unten im
            # Terminal-Dashboard mit angezeigt (kein Spam, da nur der neueste
            # Fehler + Zähler gehalten wird).
            new_msg = f"{type(e).__name__}: {e}"
            if new_msg == last_error_msg:
                last_error_count += 1
            else:
                last_error_msg = new_msg
                last_error_count = 1
except KeyboardInterrupt:
    print("\n👋 Beende Telemetrie-Skript...")
finally:
    mark_session_inactive()
