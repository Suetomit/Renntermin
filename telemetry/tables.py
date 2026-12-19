# =====================================================================================
# tables.py - Übersetzungstabellen (Zahlencodes aus dem Spiel -> lesbare Namen)
# =====================================================================================
# Das Spiel schickt nur Zahlen (z.B. Reifen 16, Team 8). Hier steht, was sie bedeuten.
# Grundlage: offizielle F1-24-UDP-Spezifikation (das Spiel läuft im Format "2024").

TYRE_COMPOUNDS = {
    16: "SOFT", 17: "MED", 18: "HARD",
    7: "INTER", 8: "WET", 15: "WET",
    19: "SUPER SOFT", 20: "SOFT", 21: "MED", 22: "HARD"
}

TEAM_IDS = {0: "Mercedes", 1: "Ferrari", 2: "Red Bull", 3: "Williams", 4: "Aston Martin",
            5: "Alpine", 6: "RB", 7: "Haas", 8: "McLaren", 9: "Sauber"}

# Offizielle penalty_type-Werte (F1 24/25 UDP-Spec) - NICHT identisch mit den
# Werten, die man intuitiv erwarten würde (0 ist z.B. Drive-Through, nicht
# Zeitstrafe!). time_sec ist nur bei Typ 4 eine echte Sekundenangabe.
PENALTY_TYPES = {
    0: "Drive Through", 1: "Stop-Go", 2: "Startplatz-Strafe", 3: "Strafen-Erinnerung",
    4: "Zeitstrafe", 5: "Verwarnung", 6: "Disqualifiziert", 7: "Von Formationsrunde entfernt",
    8: "Zu lange geparkt", 9: "Reifenregel-Verstoß", 10: "Rundenzeit ungültig",
    11: "Diese & nächste Runde ungültig", 12: "Rundenzeit ungültig (ohne Grund)",
    13: "Diese & nächste Runde ungültig (ohne Grund)", 14: "Diese & vorherige Runde ungültig",
    15: "Diese & vorherige Runde ungültig (ohne Grund)", 16: "Zurückgezogen",
    17: "Schwarze-Flagge-Timer",
}

# Offizielle infringement_type-Werte (Grund für die Strafe)
INFRINGEMENT_TYPES = {
    0: "Blockieren durch langsames Fahren", 1: "Blockieren durch Falschfahren",
    2: "Rückwärtsfahren an der Startlinie", 3: "Schwerer Zusammenstoß",
    4: "Leichter Zusammenstoß", 5: "Kollision - Position nicht zurückgegeben",
    6: "Kollision - Position mehrfach nicht zurückgegeben",
    7: "Track Limits (Zeitgewinn)", 8: "Track Limits - Überholen (einfach)",
    9: "Track Limits - Überholen (mehrfach)", 10: "Boxenausfahrt gekreuzt",
    11: "Blaue Flaggen ignoriert", 12: "Gelbe Flaggen ignoriert",
    13: "Drive-Through ignoriert", 14: "Zu viele Drive-Throughs",
    17: "Geschwindigkeit in Boxengasse", 18: "Zu lange geparkt",
    19: "Reifenregeln ignoriert", 20: "Zu viele Strafen", 21: "Mehrfache Verwarnungen",
    22: "Nahe an Disqualifikation", 25: "Runde ungültig - Track Limits (Corner Cutting)",
    26: "Runde ungültig - Track Limits (weit draußen)", 30: "Runde ungültig - Wall Riding",
    31: "Runde ungültig - Flashback benutzt", 32: "Runde ungültig - Reset to Track",
    33: "Boxengasse blockiert", 34: "Fehlstart", 43: "Safety Car - zu weit zurückgefallen",
}
