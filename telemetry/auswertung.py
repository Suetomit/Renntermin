"""
auswertung.py - rechnet aus den gesammelten Spieldaten die Ergebnisse für Firebase aus
======================================================================================
Gehört zu f1_telemetry.py (System 4). Hier steht NUR Rechnen und Zuordnen, kein Netzwerk.
Dadurch kann man diese Datei ohne Spiel und ohne Firebase testen.

Was f1_telemetry.py daraus nach Firebase schreibt:
  /telemetryArchive/<Nr>            Zusammenfassung des Rennens (liest die Website schon heute)
  /telemetryArchive/<Nr>/ergebnis   Platz, Quali-Abstand, schnellste Runde je Fahrer (Format wie /raceResults)
  /telemetryArchive/<Nr>/quali      Qualifying-Ergebnis
  /telemetryDetails/<Nr>/...        alle Runden mit Sektoren, Position, Reifen, Strafen, Boxengasse
"""

import struct

from tables import TEAM_IDS, TYRE_COMPOUNDS, PENALTY_TYPES, INFRINGEMENT_TYPES

# Session History (Paket 11): kommt reihum für jedes Auto und enthält ALLE seine Runden,
# auch wenn das Skript erst mitten in der Session gestartet wurde.
HISTORY_KOPF = '<BBBBBBB'      # Auto, Anzahl Runden, Anzahl Stints, 4x "Nummer der besten Runde/Sektor"
HISTORY_RUNDE = '<IHBHBHBB'    # Rundenzeit, S1 ms/min, S2 ms/min, S3 ms/min, Gültigkeit (14 Bytes)
HISTORY_STINT = '<BBB'         # letzte Runde des Stints, echter Reifen, angezeigter Reifen


def reifen(code):
    return TYRE_COMPOUNDS.get(code, f"?{code}")


def sicherer_schluessel(name):
    """Firebase erlaubt . # $ [ ] / nicht in Schlüsseln."""
    for zeichen in '.#$[]/':
        name = name.replace(zeichen, '_')
    return name or 'Unbekannt'


def lese_history(data, start):
    """Zerlegt ein Session-History-Paket. Gibt (auto_nr, {runden, stints}) zurück oder None."""
    groesse_runde = struct.calcsize(HISTORY_RUNDE)
    ab_runden = start + struct.calcsize(HISTORY_KOPF)
    ab_stints = ab_runden + 100 * groesse_runde
    if len(data) < ab_stints + 8 * struct.calcsize(HISTORY_STINT):
        return None
    auto, anzahl_runden, anzahl_stints = struct.unpack_from(HISTORY_KOPF, data, start)[:3]

    runden = {}
    for n in range(min(anzahl_runden, 100)):
        zeit, s1, s1m, s2, s2m, s3, s3m, flags = struct.unpack_from(HISTORY_RUNDE, data, ab_runden + n * groesse_runde)
        if zeit <= 0:
            continue  # die gerade laufende Runde hat noch keine Zeit
        runden[n + 1] = {'zeit': zeit, 's1': s1m * 60000 + s1, 's2': s2m * 60000 + s2,
                         's3': s3m * 60000 + s3, 'gueltig': bool(flags & 1)}

    stints = []
    ab = 1
    for k in range(min(anzahl_stints, 8)):
        ende, _echt, sichtbar = struct.unpack_from(HISTORY_STINT, data, ab_stints + k * 3)
        if ende > 200 or ende == 0:  # 255 = dieser Stint läuft noch
            ende = max(runden) if runden else ab
        stints.append({'compound': sichtbar, 'start_lap': ab, 'end_lap': max(ende, ab)})
        ab = max(ende, ab) + 1
    return auto, {'runden': runden, 'stints': stints}


# ---------------------------------------------------------------------
# WER SITZT IN WELCHEM AUTO?
# ---------------------------------------------------------------------
def team_passt(team_id, team_name):
    kurz = TEAM_IDS.get(team_id, '')
    voll = (team_name or '').lower()
    if kurz == 'RB':
        return 'rb' in voll or 'racing bulls' in voll
    return bool(kurz) and kurz.lower() in voll


def finde_fahrer(roster, name):
    """Gleiche Regel wie die Website: Racenet-Name, sonst bei KI der volle Name oder der Nachname."""
    n = str(name or '').replace('[KI]', '').replace('_KI_', '').strip().lower()
    if not n:
        return None
    for regel in (
        lambda d: str(d.get('racenetName') or '').strip().lower() == n,
        lambda d: str(d.get('racenet') or '').lower() == n,
        lambda d: not d.get('human') and str(d.get('name') or '').lower() == n,
        lambda d: not d.get('human') and str(d.get('name') or '').lower().split(' ')[-1:] == [n],
    ):
        for d in roster:
            if regel(d):
                return d
    return None


def namen_zuordnen(teilnehmer, roster, fest):
    """teilnehmer: {auto_nr: {name, team_id, ist_ki, startnummer}}
    fest: {auto_nr: racenet-Name} - einmal sicher erkannte Menschen bleiben es für die ganze Session
          (z.B. wenn jemand rausfliegt und die KI das Auto übernimmt).
    Grundsatz: Lieber "Unbekannt" speichern als raten."""
    namen = {}
    versteckt = []
    for i, t in teilnehmer.items():
        if i in fest:
            namen[i] = fest[i]
            continue
        roh = t['name']
        if roh and roh.lower() != 'player':  # "Player" = Online-Name im Spiel ausgeblendet
            d = finde_fahrer(roster, roh)
            if t['ist_ki']:
                namen[i] = f"[KI] {roh}"
            elif d and d.get('human'):
                namen[i] = fest[i] = d.get('racenet') or roh
            else:
                namen[i] = roh
        elif t['ist_ki']:
            namen[i] = f"[KI] Auto {t['startnummer']}"
        else:
            versteckt.append(i)

    vergeben = {n.lower() for n in namen.values()}
    for i in versteckt:
        t = teilnehmer[i]
        kandidaten = [d['racenet'] for d in roster
                      if d.get('human') and d.get('racenet') and team_passt(t['team_id'], d.get('team'))
                      and d['racenet'].lower() not in vergeben]
        gleiche_team = [j for j in versteckt if teilnehmer[j]['team_id'] == t['team_id']]
        if len(kandidaten) == 1 and len(gleiche_team) == 1:
            namen[i] = fest[i] = kandidaten[0]
        else:
            namen[i] = f"Unbekannt ({TEAM_IDS.get(t['team_id'], t['team_id'])} {t['startnummer']})"

    # Zwei Autos dürfen nie denselben Schlüssel bekommen, sonst überschreibt eines das andere
    benutzt = {}
    for i in sorted(namen):
        key = namen[i].lower()
        benutzt[key] = benutzt.get(key, 0) + 1
        if benutzt[key] > 1:
            namen[i] = f"{namen[i]} ({benutzt[key]})"
    return namen


# ---------------------------------------------------------------------
# AUSWERTUNG EINER SESSION
# ---------------------------------------------------------------------
def status_text(result_status):
    """4 = nicht ins Ziel, 5 = disqualifiziert, 6 = nicht gewertet, 7 = aufgegeben."""
    return 'DSQ' if result_status == 5 else 'DNF' if result_status in (4, 6, 7) else ''


def strafe(ereignis):
    """Macht aus einem PENA-Ereignis einen lesbaren Eintrag."""
    typ, grund, sekunden, runde = ereignis
    return {'art': PENALTY_TYPES.get(typ, f"Typ {typ}"), 'grund': INFRINGEMENT_TYPES.get(grund, ''),
            'sekunden': sekunden if typ == 4 and sekunden < 255 else 0, 'runde': runde}


def runden_von(auto, history, live_runden):
    """Alle Runden eines Autos: Zeiten aus der History (offiziell), Position/Box aus der Live-Mitschrift."""
    offiziell = history.get(auto, {}).get('runden', {})
    live = live_runden.get(auto, {})
    return {n: {**live.get(n, {}), **offiziell.get(n, {})} for n in sorted(set(offiziell) | set(live))}


def beste_runde(runden):
    gueltig = [r for r in runden.values() if r.get('zeit', 0) > 0 and r.get('gueltig', True)]
    return min(gueltig, key=lambda r: r['zeit']) if gueltig else None


def fahrer_daten(s):
    """s = dict mit allem, was f1_telemetry.py gesammelt hat (siehe dort: sammle_stand()).
    Gibt für jedes benutzte Auto ein dict mit allen Werten zurück."""
    final = s['final']
    autos = sorted(final) if final else sorted(i for i, l in s['lap'].items() if l.car_position > 0)
    ergebnis = []
    for i in autos:
        lap = s['lap'].get(i)
        fd = final.get(i)
        runden = runden_von(i, s['history'], s['runden'])
        beste = beste_runde(runden)
        best_ms = (fd and fd['best_ms']) or (beste['zeit'] if beste else 0)
        if fd:
            stints = fd['stints']
        else:
            stints = s['history'].get(i, {}).get('stints') or s['stints'].get(i, [])
        pos = fd['pos'] if fd else lap.car_position
        status = fd['result_status'] if fd else lap.result_status
        ergebnis.append({
            'auto': i,
            'name': s['namen'].get(i, f"Auto {i + 1}"),
            'pos': pos,
            'status': status,
            'startplatz': fd['grid'] if fd else lap.grid_position,
            'punkte': fd['punkte'] if fd else 0,
            'gesamtzeit': fd['total_time'] if fd else 0,
            'best_ms': best_ms,
            # die Sektoren nur dann übernehmen, wenn sie wirklich zur besten Runde gehören
            'beste': beste if beste and abs(beste['zeit'] - best_ms) <= 1 else None,
            'runden': runden,
            'stints': stints,
            'stopps': fd['pit_stops'] if fd else lap.num_pit_stops,
            # Ereignisse können per UDP verloren gehen, das Endergebnis des Spiels zählt mit
            'strafen_anzahl': max(s['strafen_anzahl'].get(i, 0), fd['num_pen'] if fd else 0),
            'strafsekunden': fd['pen_time'] if fd else 0,
            'strafen': [strafe(e) for e in s['strafen'].get(i, [])],
            'boxengasse': s['box'].get(i, []),
        })
    return ergebnis


def details(fahrer):
    """Alle Einzelheiten für /telemetryDetails (Runde für Runde)."""
    alle = {}
    for f in fahrer:
        runden = []
        letzte = max(f['runden'], default=0)
        for n, r in f['runden'].items():
            eintrag = {'n': n, **r}
            if n == letzte and not eintrag.get('pos') and f['status'] == 3:
                eintrag['pos'] = f['pos']  # Zielrunde: Position = Endplatz
            for st in f['stints']:
                if st['start_lap'] <= n <= st['end_lap']:
                    eintrag['reifen'] = reifen(st['compound'])
            runden.append(eintrag)
        alle[sicherer_schluessel(f['name'])] = {
            'startplatz': f['startplatz'], 'pos': f['pos'], 'status': status_text(f['status']),
            'punkte': f['punkte'], 'gesamtzeitS': round(f['gesamtzeit'], 3), 'strafsekunden': f['strafsekunden'],
            'runden': runden, 'strafen': f['strafen'], 'boxengasse': f['boxengasse'],
        }
    return alle


def renn_zusammenfassung(fahrer):
    """Die Felder, die die Website heute schon liest - Namen und Aufbau unverändert."""
    z = {'strategies': {}, 'pitStops': {}, 'bestLaps': {}, 'penalties': {}}
    schnellste = None
    for f in fahrer:
        key = sicherer_schluessel(f['name'])
        z['strategies'][key] = [{**st, 'compound': reifen(st['compound'])} for st in f['stints']]
        z['pitStops'][key] = f['stopps']
        z['penalties'][key] = f['strafen_anzahl']
        if f['best_ms'] > 0:
            z['bestLaps'][key] = f['best_ms'] / 1000
            if schnellste is None or f['best_ms'] / 1000 < schnellste['lap_time_s']:
                schnellste = {'driver': f['name'], 'lap_time_s': f['best_ms'] / 1000, 'car_idx': f['auto']}
    z['fastestLap'] = schnellste
    return z


def renn_ergebnis(fahrer, roster, quali):
    """Gleiches Format wie /raceResults/<Nr>: {Fahrername: {pos, qualGap, fastestLap}}."""
    zeiten = {}
    for name, q in ((quali or {}).get('fahrer') or {}).items():
        d = finde_fahrer(roster, name)
        if d and q.get('gap') is not None:
            zeiten[d.get('name')] = f"{q['gap']:.3f}"
    mit_zeit = [f for f in fahrer if f['best_ms'] > 0]
    schnellster = min(mit_zeit, key=lambda f: f['best_ms'])['auto'] if mit_zeit else None
    ergebnis = {}
    for f in fahrer:
        d = finde_fahrer(roster, f['name'])
        if not d or not d.get('name') or d.get('inPointsGrid') is False:
            continue
        ergebnis[sicherer_schluessel(d['name'])] = {
            'pos': status_text(f['status']) or str(f['pos']),
            'qualGap': zeiten.get(d['name'], ''),
            'fastestLap': f['auto'] == schnellster,
        }
    return ergebnis


def quali_teil(fahrer):
    """Ergebnis EINER Quali-Session (bei Q1/Q2/Q3 gibt es drei davon)."""
    teil = {}
    for f in fahrer:
        eintrag = {'pos': f['pos'], 'runden': len(f['runden']), 'status': status_text(f['status'])}
        if f['best_ms'] > 0:
            eintrag['bestzeit'] = f['best_ms'] / 1000
        if f['beste']:
            eintrag.update({k: f['beste'].get(k, 0) for k in ('s1', 's2', 's3')})
        teil[sicherer_schluessel(f['name'])] = eintrag
    return teil


def quali_gesamt(teile):
    """Fasst Q1/Q2/Q3 (bzw. die eine Kurz-Quali) zusammen. teile: {"s<session_typ>": {fahrer: {...}}}
    Jeder Fahrer zählt mit der Zeit aus dem letzten Abschnitt, in dem er eine gefahren ist.
    gap = Abstand zur schnellsten Zeit des höchsten Abschnitts (Pole)."""
    gesamt = {}
    pole = None
    for typ in sorted(teile, key=lambda k: int(k[1:])):   # Schlüssel heißen "s5", "s6", "s7"
        zeiten = [e['bestzeit'] for e in teile[typ]['fahrer'].values() if e.get('bestzeit')]
        if zeiten:
            pole = min(zeiten)
        for name, e in teile[typ]['fahrer'].items():
            if e.get('bestzeit') or name not in gesamt:
                gesamt[name] = dict(e)
    for e in gesamt.values():
        if pole is not None and e.get('bestzeit'):
            e['gap'] = round(e['bestzeit'] - pole, 3)
    return gesamt, pole
