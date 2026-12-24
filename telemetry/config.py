# =====================================================================================
# config.py - ALLE Einstellungen des Telemetrie-Skripts an einer Stelle
# =====================================================================================
# Hier änderst du Ports, Adressen und Schalter. Der eigentliche Code steht in f1_telemetry.py.
#
# So hängen die Teile zusammen:
#   F1 25 (Spiel)  --UDP-Pakete-->  f1_telemetry.py (dein PC)  --Internet-->  Firebase  -->  Website (Tab "Live")
# Im Spiel muss unter Einstellungen -> Telemetrie: UDP-Telemetrie AN, IP-Adresse = diese Config (UDP_IP),
# Port = UDP_PORT und UDP-Format = "2024" stehen.
import os

# Ordner, in dem dieses Skript liegt (damit der Schlüssel auch gefunden wird, wenn man das Skript aus einem anderen Ordner startet)
_HIER = os.path.dirname(os.path.abspath(__file__))

# ---------------- Spiel -> Skript (UDP) ----------------
UDP_IP = "127.0.0.1"      # 127.0.0.1 = Spiel läuft auf demselben PC wie dieses Skript
UDP_PORT = 20777          # muss mit dem Port in den Telemetrie-Einstellungen von F1 25 übereinstimmen
RECV_BUFFER_BYTES = 1 << 20   # 1 MB Empfangspuffer: in einer vollen Online-Lobby kommen viele Pakete, sonst gehen welche verloren

# ---------------- Skript -> Firebase ----------------
FIREBASE_ENABLED = True   # False = nur Anzeige im Terminal, nichts wird ins Internet gesendet (z.B. zum Testen)
# Der Schlüssel (Dienstkonto) kommt aus: Firebase-Konsole -> Projekteinstellungen -> Dienstkonten -> "Neuen privaten Schlüssel generieren".
# Die Datei muss "serviceAccountKey.json" heißen und neben diesem Skript liegen. Sie ist geheim und darf NIE auf GitHub landen!
FIREBASE_CRED_PATH = os.path.join(_HIER, "serviceAccountKey.json")
FIREBASE_DB_URL = "https://gurkensohne-cup-default-rtdb.europe-west1.firebasedatabase.app"
LIVE_PUSH_INTERVAL = 0.5  # Sekunden zwischen Live-Updates (RTDB schonen, aber engmaschig genug für flüssige Bewegung)

# Die Rennnummer wird beim Start automatisch aus Firebase (/currentRaceNumber) gelesen. Sie wird im Admin-Bereich der
# Website gesetzt, sobald dort ein Rennen per Knopf als "gefahren" markiert wird (Tab "Kalender").
# Zwei Rennen an einem Tag: Skript nach Rennen 1 mit Strg+C beenden, Rennen 1 im Admin als gefahren markieren,
# Skript neu starten - die Nummer stimmt dann automatisch. Klappt der Abruf nicht, wird einmal im Terminal nachgefragt.

# ---------------- Archiv ----------------
RACE_SESSION_TYPES = (15, 16, 17)         # Rennen, Rennen 2, Rennen 3
ARCHIVE_ONLY_RACE = True                  # False = auch Training ins Rennarchiv (nur für Tests)
QUALI_SESSION_TYPES = (5, 6, 7, 8, 9)     # Q1, Q2, Q3, Kurz-Quali, One-Shot -> .../quali
SPRINT_QUALI_TYPES = (10, 11, 12, 13, 14) # Sprint-Quali -> .../sprintQuali

# ---------------- Mitspieler mit versteckten Namen ----------------
# Fallback-Liste (racenet-Name + Team), falls in Firebase noch kein driverRoster gespeichert ist.
# Im Normalfall kommt die Liste aus Firebase (Admin -> Fahrer).
DEFAULT_HUMAN_TEAMS = [
    {"racenet": "RealSuetomit",  "team": "Visa Cash App RB"},
    {"racenet": "lafillederue",  "team": "Visa Cash App RB"},
    {"racenet": "niklasschwei",  "team": "Aston Martin"},
    {"racenet": "loeffel00",     "team": "Kick Sauber"},
    {"racenet": "Bidox2",        "team": "Red Bull"},
    {"racenet": "HenkelPog",     "team": "Alpine"},
    {"racenet": "PotatokingDE",  "team": "Ferrari"},
    {"racenet": "beiunszuhause", "team": "McLaren"},
]

# ---------------- Live-Karte und "Spieler weg"-Erkennung ----------------
TRACK_TRACE_MIN_DIST = 5.0     # Meter Mindestabstand zwischen aufgezeichneten Streckenpunkten (Runde 1 des eigenen Autos)
STALE_THRESHOLD_SECONDS = 12.0 # so lange ohne neue Daten, dann gilt ein Mitspieler als "weg"
