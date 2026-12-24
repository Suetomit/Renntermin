// =====================================================================================
// js/admin/main.js - Admin-Bereich (admin.html): Ergebnisse, Kalender, Fahrer, Termin, Saison, Rivalen, Design, Racenet, Predict
// =====================================================================================
// Anmeldung per E-Mail/Passwort über Firebase Auth. Nach dem Login darf diese Seite direkt in Firebase schreiben
// (raceResults, raceStatus, driverRoster, ...). Siehe firebase/DATENPFADE.md, wer was schreibt.
// Zugang: js/config.js. Kalender und Notfall-Fahrerliste: js/shared/constants.js.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import { getDatabase, ref, onValue, set } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import * as RL from '../shared/rivalry.js';
import { FIREBASE_CONFIG } from '../config.js';
import { MASTER, DEF } from '../shared/constants.js';
import * as TM from '../shared/termine.mjs';
import { setupRacenet } from './racenet-import.js';
import { setupPredictAdmin } from './predict-admin.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';

const fb = initializeApp(FIREBASE_CONFIG);
const db = getDatabase(fb), auth = getAuth(fb);

const TEAMS = ['Ferrari', 'McLaren', 'Red Bull', 'Mercedes-AMG Petronas', 'Aston Martin', 'Alpine', 'Williams', 'Visa Cash App RB', 'Kick Sauber', 'Haas'];
const $ = id => document.getElementById(id);
const toArr = v => v ? (Array.isArray(v) ? v : Object.values(v)) : [];
const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fmt = s => new Date(s + 'T00:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });

let U = null, tab = 'res', rn = 1, S = { persons: [] }, RR = {}, RS = {}, SA = {}, roster = null, cal = null, season = 1, DS = {}, RV = {}, TA = {};
let rd = null, cd = null, pickD = '', ts = '14:00', te = '18:00', msg = '', started = false;

const races = () => (cal || MASTER.map(m => m.code)).map((c, i) => ({ ...MASTER.find(m => m.code === c), num: i + 1 })).filter(r => r.code);

function start() {
  if (started) return; started = true;
  const on = (p, f) => onValue(ref(db, p), s => { f(s.val()); paint(); }, () => { msg = 'Lesefehler bei ' + p; paint(); });
  on('renntermin', v => { const list = TM.liste(v); S = { persons: toArr(v && v.persons), list, date: list[0]?.date, start: list[0]?.start, end: list[0]?.end }; });
  on('raceResults', v => RR = v || {});
  on('raceStatus', v => RS = v || {});
  on('seasons', v => SA = v || {});
  on('currentSeason', v => season = v || 1);
  on('siteSettings', v => DS = v || {});
  on('rivalries', v => RV = v || {});
  on('telemetryArchive', v => TA = v || {});
  on('driverRoster', v => { const l = toArr(v); roster = l.length ? l : null; rd = null; });
  on('raceCalendarCodes', v => { const l = toArr(v); cal = l.length ? l : null; cd = null; });
  setTimeout(() => settle().catch(console.error), 2500);
}
// Nicht neu zeichnen, während gerade getippt wird (sonst gehen Eingaben verloren)
function paint() { const a = document.activeElement; if (a && /INPUT|SELECT/.test(a.tagName) && U) return; render(); }

async function w(fn, ok) {
  try { await fn(); msg = ok; } catch (e) { console.error(e); msg = 'Fehler: ' + (e.code === 'PERMISSION_DENIED' || /permission/i.test(e.message) ? 'keine Berechtigung (Login prüfen)' : e.message); }
  render();
}

// ---------- Abschnitte ----------
function secRes() {
  const rs = races(); if (!rs.find(r => r.num === rn)) rn = rs[0].num;
  const cur = RR[rn] || {};
  return `<div class="card"><h2>Rennergebnis eintragen</h2>
    <select id="rsel">${rs.map(r => `<option value="${r.num}" ${r.num === rn ? 'selected' : ''}>#${r.num} ${r.country} (${r.code})</option>`).join('')}</select>
    <div class="sub" style="margin:8px 0">Platz (1 bis 20 oder DNF), Quali-Abstand zur Pole in Sekunden (oder DNF), ⚡ = schnellste Runde.</div>
    ${(roster || DEF).map((d, i) => [d, i]).filter(([d]) => RL.inGrid(d)).map(([d, i]) => { const e = cur[d.name] || {};
      return `<div class="rr"><b>${esc(d.human || d.name)}</b><input class="rp" data-i="${i}" placeholder="Platz" value="${esc(e.pos)}"><input class="rq" data-i="${i}" placeholder="Quali-Gap" value="${esc(e.qualGap)}"><input type="radio" name="fl" value="${i}" ${e.fastestLap ? 'checked' : ''} aria-label="Schnellste Runde"></div>`; }).join('')}
    <button class="btn" data-a="saveRes">Ergebnis speichern</button>
    <button class="btn ghost" data-a="nofl">Schnellste Runde abwählen</button></div>`;
}
async function saveRes() {
  const o = {}, fl = document.querySelector('input[name=fl]:checked');
  (roster || DEF).forEach((d, i) => {
    const p = (document.querySelector(`.rp[data-i="${i}"]`) || { value: '' }).value.trim(), q = (document.querySelector(`.rq[data-i="${i}"]`) || { value: '' }).value.trim(), f = !!fl && +fl.value === i;
    if (p || q || f) o[d.name] = { pos: p, qualGap: q, fastestLap: f };
  });
  await w(() => set(ref(db, 'raceResults/' + rn), Object.keys(o).length ? o : null), 'Ergebnis gespeichert ✓');
}

function secCal() {
  if (!cd) cd = cal ? [...cal] : MASTER.map(m => m.code);
  return `<div class="card"><h2>Rennkalender dieser Saison</h2>
    <div class="sub">Haken setzen, mit ▲▼ sortieren, Rennen als gefahren markieren. Beim Umsortieren ändern sich die Rennnummern, das bitte nur vor Saisonstart tun.</div>
    ${MASTER.map(m => { const i = cd.indexOf(m.code), inc = i >= 0, num = i + 1, done = inc && !!RS[num];
      return `<div class="row" style="${inc ? '' : 'opacity:.45'}"><input type="checkbox" data-a="tc" data-v="${m.code}" ${inc ? 'checked' : ''} aria-label="${m.country}">
        <div class="grow">${inc ? num + '. ' : ''}${m.country} <span class="sub">${m.city}</span></div>
        ${inc ? `<button class="mini" data-a="mv" data-v="${m.code}" data-d="-1">▲</button><button class="mini" data-a="mv" data-v="${m.code}" data-d="1">▼</button><button class="mini ${done ? 'on' : ''}" data-a="dn" data-v="${num}">${done ? '✓ gefahren' : 'offen'}</button>` : ''}</div>`; }).join('')}
    <button class="btn" data-a="saveCal">Kalender speichern</button></div>`;
}

function secDrv() {
  if (!rd) rd = (roster || DEF).map(d => ({ name: d.name, racenet: d.racenet || '', racenetName: d.racenetName || '', team: d.team, human: d.human || '', code: d.code || '', photo: d.photo || '', noRivalry: !!d.noRivalry, noGrid: d.inPointsGrid === false, cardGes: d.cardGes || '' }));
  return `<div class="card"><h2>Fahrer</h2>
    ${roster ? '' : '<div class="sub" style="color:var(--gold)">In Firebase ist noch kein Roster gespeichert. Das hier ist die Standardliste, bitte Ingame- und Racenet-Namen ergänzen und speichern.</div>'}
    <div class="sub">Liga-Name leer lassen = KI-Fahrer. Wird der volle Name geändert, passen alte Ergebnisse nicht mehr zu diesem Fahrer.</div></div>
    ${rd.map((d, i) => `<div class="card"><div class="g2"><input data-i="${i}" data-k="name" value="${esc(d.name)}" placeholder="Voller Name"><input data-i="${i}" data-k="racenet" value="${esc(d.racenet)}" placeholder="Ingame-/Steam-Name (Live-Telemetrie)"></div>
      <input data-i="${i}" data-k="racenetName" value="${esc(d.racenetName)}" placeholder="Racenet-Name (nur für den CSV-Import)" style="margin-bottom:8px">
      <div class="g2"><select data-i="${i}" data-k="team">${TEAMS.map(t => `<option ${d.team === t ? 'selected' : ''}>${t}</option>`).join('')}</select><input data-i="${i}" data-k="human" value="${esc(d.human)}" placeholder="Liga-Name (leer = KI)"></div>
      <div class="g2"><input data-i="${i}" data-k="code" maxlength="3" value="${esc(d.code)}" placeholder="Code, 3 Buchstaben"><input data-i="${i}" data-k="photo" value="${esc(d.photo)}" placeholder="Foto-Dateiname"></div>
      <label class="sub" style="display:flex;align-items:center;gap:8px;margin:6px 0"><input type="checkbox" data-i="${i}" data-k="noRivalry" ${d.noRivalry ? 'checked' : ''}> Keine Rivalitäten (ersetzt/ausgeschieden)</label>
      <label class="sub" style="display:flex;align-items:center;gap:8px;margin:6px 0"><input type="checkbox" data-i="${i}" data-k="noGrid" ${d.noGrid ? 'checked' : ''}> Nur Bild/Karte, nicht im Punkte-Grid</label>
      <input data-i="${i}" data-k="cardGes" value="${esc(d.cardGes)}" placeholder="Karten-GES (nur Karten-Fahrer, Standard 60)" style="margin-bottom:8px">
      <button class="del" data-a="del" data-v="${i}">✕ Fahrer entfernen</button></div>`).join('')}
    <button class="btn ghost" data-a="add">+ Fahrer hinzufügen</button>
    <button class="btn" data-a="saveRos">Fahrer speichern</button>`;
}

function secTerm() {
  const today = iso(new Date()), m = {}, n = (roster || DEF).filter(d => d.human).length;
  S.persons.forEach(p => (p.slots || []).forEach(s => { if (s.date >= today) (m[s.date] = m[s.date] || []); if (!m[s.date].includes(p.name)) m[s.date].push(p.name); }));
  const ds = Object.keys(m).sort((a, b) => m[b].length - m[a].length || a.localeCompare(b));
  return `<div class="card"><h2>Renntermin</h2>
    ${S.date ? `<div>${S.list.map(x => `<b>${fmt(x.date)}</b>, ${x.start} bis ${x.end} Uhr`).join('<br>')} <button class="del" data-a="unconf">Alle Termine aufheben</button></div>` : '<div class="sub">Kein Termin festgelegt.</div>'}
    <div class="sub" style="margin-top:12px">Tag wählen (Anzahl Zusagen in Klammern):</div>
    <div class="pick">${ds.length ? ds.map(d => `<button class="${pickD === d ? 'on' : ''}" data-a="pd" data-v="${d}">${fmt(d)} (${m[d].length}/${n})</button>`).join('') : '<span class="sub">Noch keine Einträge.</span>'}</div>
    <div class="g2"><input type="time" id="ts" value="${ts}"><input type="time" id="te" value="${te}"></div>
    <button class="btn" data-a="conf">Termin festlegen</button></div>
    <div class="card"><h2>Verfügbarkeiten</h2><div class="sub">${S.persons.length} Fahrer haben eingetragen.</div>
    <button class="btn red" data-a="rst">Alle Verfügbarkeiten und den Termin zurücksetzen</button></div>`;
}

function secSea() {
  const done = Object.keys(RR).filter(k => RR[k] && Object.keys(RR[k]).length).length, arch = Object.keys(SA).map(Number).sort((a, b) => a - b);
  return `<div class="card"><h2>Saison ${season}</h2><div class="sub">${done} von ${races().length} Rennen mit Ergebnissen.</div>
    <button class="btn red" data-a="newSeason">Saison ${season} beenden und Saison ${season + 1} starten</button>
    <div class="sub" style="margin-top:10px">Ergebnisse, Status und Punktestand werden zurückgesetzt. Elo und Streckenrekorde bleiben erhalten, die alte Saison wird archiviert.</div></div>
    <div class="card"><h2>Telemetrie-Daten korrigieren</h2>
      <div class="sub" style="margin-bottom:8px">Falsches Archiv oder falscher Streckenrekord? Das löscht das Telemetrie-Archiv dieses Rennens und den Streckenrekord der Strecke. Rekorde aus anderen Archiven werden danach automatisch neu berechnet. Achtung: Alle Bestzeiten, Strategien und Strafen dieses Rennens gehen dabei verloren. Zum Korrigieren von Rundenzeiten besser den Tab "Racenet" nutzen.</div>
      <select id="dsel">${races().map(r => `<option value="${r.num}">#${r.num} ${r.country} (${r.city})</option>`).join('')}</select>
      <button class="btn red" data-a="resetTel">Archiv und Streckenrekord zurücksetzen</button></div>
    ${arch.length ? `<div class="card"><h2>Archiv</h2>${arch.map(n => `<div class="row">Saison ${n}<span class="sub grow" style="text-align:right">${Object.keys((SA[n] && SA[n].raceResults) || {}).length} Rennen, beendet am ${new Date(SA[n].endedAt).toLocaleDateString('de-DE')}</span></div>`).join('')}</div>` : ''}`;
}

const rctx = () => ({ RR, TA, roster: (roster || DEF).filter(RL.inGrid), races: races().map(r => ({ num: r.num, country: r.country, done: !!RS[r.num] })) });
async function settle() {
  const upd = RL.planSettle(rctx(), RV);
  for (const [id, rv] of Object.entries(upd)) { await set(ref(db, 'rivalries/' + id), rv); RV[id] = rv; }
}
function secRiv() {
  const L = (roster || DEF).filter(RL.inGrid), c = rctx(), lab = n => esc((L.find(d => d.name === n) || {}).human || n);
  const opt = '<option value="">Fahrer wählen</option>' + L.map(d => `<option value="${esc(d.name)}">${esc(d.human || d.name)}</option>`).join('');
  return `<div class="card"><h2>Neue Rivalität</h2><div class="g2"><select id="rv_a">${opt}</select><select id="rv_b">${opt}</select></div>
    <select id="rv_t"><option value="press">Presse</option><option value="points">Nahe WM-Punkte</option><option value="title">Meisterschaftskampf</option><option value="team">Teamrivalität</option></select>
    <button class="btn" data-a="rvAdd">Rivalität anlegen</button>
    <div class="sub" style="margin-top:8px">Maximal 3 aktive Rivalitäten pro Fahrer, weitere warten automatisch und verfallen, wenn nach 2 Rennen kein Platz frei wurde. Die Auswertung (3 Rennen, Knockout ab 5 Punkten Vorsprung nach 2 Rennen) läuft automatisch.</div></div>
    ${Object.entries(RV).map(([id, rv]) => { const v = ['ended', 'expired', 'queued'].includes(rv.status) ? null : RL.rvView(c, rv);
      return `<div class="card"><div><b>${lab(rv.a)}</b> gegen <b>${lab(rv.b)}</b></div><div class="sub">${rv.type}, ${!v ? ({ expired: 'verfallen', queued: 'wartet auf freien Platz', ended: 'beendet' }[rv.status] || 'beendet') : v.done ? 'entschieden' : 'aktiv'}${v ? `, ${v.ta}:${v.tb}` : ''}, Start ab Rennen ${rv.startRace}</div>
      <div style="margin-top:8px">${['ended', 'expired'].includes(rv.status) || rv.result ? '' : `<button class="mini" data-a="rvEnd" data-v="${id}">Ohne Wertung beenden</button> `}<button class="del" data-a="rvDel" data-v="${id}">Löschen</button></div></div>`; }).join('')}
    <div class="card"><button class="btn ghost" data-a="rvSettle">Entschiedene Rivalitäten abrechnen</button>
    <button class="btn red" data-a="rvTeam">Team-Shuffle: alle Team-Rivalitäten beenden</button></div>`;
}
function secDes() {
  const d = DS || {};
  return `<div class="card"><h2>Design der Seite</h2>
    <div class="sub" style="margin-bottom:10px">Hintergrundbild: Dateiname aus deinem Repo (z.B. header_banner.png) oder ein https-Link. Leer = einfarbig.</div>
    <input id="ds_bg" value="${esc(d.bg)}" placeholder="Dateiname oder Link">
    <div class="sub" style="margin:14px 0 4px">Abdunklung des Hintergrunds: <b id="ds_dv">${d.dim ?? 60}</b> %</div>
    <input type="range" id="ds_dim" min="0" max="90" value="${d.dim ?? 60}" oninput="document.getElementById('ds_dv').textContent=this.value">
    <div class="sub" style="margin:14px 0 4px">Akzentfarbe (Buttons, Hervorhebungen)</div>
    <input type="color" id="ds_acc" value="${d.accent || '#ffd23f'}" style="height:44px;padding:4px">
    <button class="btn" data-a="saveDes">Design speichern</button>
    <button class="btn ghost" data-a="resetDes">Auf Standard zurücksetzen</button>
    <div class="sub" style="margin-top:10px">Wirkt sofort auf index_v2.html, ein Neuladen der Seite reicht.</div></div>`;
}

// Racenet-Import (siehe racenet-import.js)
const RN = setupRacenet({ db, ref, set, RL, ctx: () => ({ roster: roster || DEF, races: races(), RR, TA }), render: () => render() });
// F1-Predict (echte Formel 1, siehe predict-admin.js)
const PA = setupPredictAdmin({ render: () => render(), esc });
const SEC = { res: secRes, cal: secCal, drv: secDrv, term: secTerm, sea: secSea, riv: secRiv, des: secDes, rn: RN.html, pr: PA.html };
const TABS = [['res', '🏁 Ergebnisse'], ['cal', '🗓️ Kalender'], ['drv', '🏎️ Fahrer'], ['term', '📅 Termin'], ['sea', '🏆 Saison'], ['riv', '🥊 Rivalen'], ['des', '🎨 Design'], ['rn', '📥 Racenet'], ['pr', '🔮 Predict']];

function render() {
  const a = $('app');
  if (!U) {
    a.innerHTML = `<div class="card" style="margin-top:60px"><h2>Admin-Login</h2>
      <input type="email" id="em" placeholder="E-Mail" autocomplete="username" style="margin-bottom:8px"><input type="password" id="pw" placeholder="Passwort" autocomplete="current-password">
      <button class="btn" data-a="in">Anmelden</button><div class="msg">${msg}</div></div>`;
    return;
  }
  a.innerHTML = `<div class="top"><span>⚙️ Admin</span><span><a href="index.html">zur Seite</a><button class="lnk" data-a="out">Abmelden</button></span></div>
    <div class="seg">${TABS.map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-a="tab" data-v="${k}">${l}</button>`).join('')}</div>
    ${SEC[tab]()}${tab === 'pr' ? '' : `<div class="msg">${msg}</div>`}`;
}

// ---------- Aktionen ----------
const A = {
  in: async () => { try { await signInWithEmailAndPassword(auth, $('em').value.trim(), $('pw').value); msg = ''; } catch (e) { msg = 'Anmeldung fehlgeschlagen. E-Mail oder Passwort prüfen.'; } },
  out: () => signOut(auth),
  tab: t => { tab = t.dataset.v; msg = ''; },
  saveRes,
  nofl: () => { document.querySelectorAll('input[name=fl]').forEach(r => r.checked = false); return 'keep'; },
  tc: t => { const c = t.dataset.v, i = cd.indexOf(c); if (i >= 0) { if (cd.length > 1) cd.splice(i, 1); } else cd.push(c); },
  mv: t => { const i = cd.indexOf(t.dataset.v), j = i + +t.dataset.d; if (i >= 0 && j >= 0 && j < cd.length) [cd[i], cd[j]] = [cd[j], cd[i]]; },
  dn: async t => {
    const num = +t.dataset.v, nv = !RS[num];
    await w(async () => {
      await set(ref(db, 'raceStatus/' + num), nv);
      const nx = races().find(r => !(r.num === num ? nv : RS[r.num]));
      await set(ref(db, 'currentRaceNumber'), nx ? nx.num : null);
    }, nv ? 'Als gefahren markiert ✓' : 'Zurückgesetzt ✓');
  },
  saveCal: () => w(() => set(ref(db, 'raceCalendarCodes'), cd), 'Kalender gespeichert ✓'),
  add: () => rd.push({ name: 'Neuer Fahrer', racenet: '', racenetName: '', team: TEAMS[0], human: '', code: '', photo: '', noRivalry: false, noGrid: false, cardGes: '' }),
  del: t => { const d = rd[+t.dataset.v]; if (confirm(`"${d.name}" wirklich entfernen?`)) rd.splice(+t.dataset.v, 1); },
  saveRos: () => {
    if (!rd.length) { msg = 'Die Fahrerliste darf nicht leer sein.'; return; }
    const out = rd.map(d => ({ name: d.name.trim(), racenet: d.racenet.trim() || null, racenetName: (d.racenetName || '').trim() || null, team: d.team, human: d.noGrid ? null : (d.human.trim() || null), code: d.code.trim().toUpperCase() || null, photo: d.photo.trim() || '', noRivalry: d.noRivalry ? true : null, inPointsGrid: d.noGrid ? false : null, cardGes: d.noGrid ? (parseInt(d.cardGes, 10) || null) : null }));
    return w(() => set(ref(db, 'driverRoster'), out), 'Fahrer gespeichert ✓');
  },
  pd: t => { pickD = t.dataset.v; },
  conf: () => {
    if (!pickD) { msg = 'Bitte zuerst einen Tag wählen.'; return; }
    // Kommt dazu; ein Termin, der sich damit überschneidet, wird ersetzt
    const list = (S.list || []).filter(x => !(x.date === pickD && ts < x.end && te > x.start)).concat({ date: pickD, start: ts, end: te });
    return w(async () => { for (const [k, v] of Object.entries(TM.felder(list))) await set(ref(db, 'renntermin/' + k), v); }, 'Termin festgelegt ✓');
  },
  unconf: () => confirm('Renntermin wirklich aufheben?') && w(async () => { for (const k of ['confirmed', 'confirmedDate', 'confirmedStart', 'confirmedEnd']) await set(ref(db, 'renntermin/' + k), null); }, 'Termin aufgehoben ✓'),
  rst: () => confirm('ALLE Verfügbarkeiten und den Termin zurücksetzen?') && w(() => set(ref(db, 'renntermin'), null), 'Zurückgesetzt ✓'),
  saveDes: () => w(() => set(ref(db, 'siteSettings'), { bg: $('ds_bg').value.trim() || null, dim: +$('ds_dim').value, accent: $('ds_acc').value }), 'Design gespeichert ✓'),
  resetDes: () => w(() => set(ref(db, 'siteSettings'), null), 'Zurückgesetzt ✓'),
  rvAdd: () => {
    const a = $('rv_a').value, b = $('rv_b').value, t = $('rv_t').value, c = rctx();
    if (!a || !b || a === b) { msg = 'Bitte zwei verschiedene Fahrer wählen.'; return; }
    if (Object.values(RV).some(r => !['ended', 'expired'].includes(r.status) && !r.result && ((r.a === a && r.b === b) || (r.a === b && r.b === a)) && !RL.rvView(c, r).done)) { msg = 'Diese Rivalität läuft bereits.'; return; }
    const q = RL.activeCount(c, RV, a) >= 3 || RL.activeCount(c, RV, b) >= 3, nx = races().find(r => !RS[r.num]);
    return w(() => set(ref(db, 'rivalries/r' + Date.now()), { a, b, type: t, status: q ? 'queued' : 'active', startRace: nx ? nx.num : races().length + 1, createdAt: Date.now(), ...(q ? { queueRace: nx ? nx.num : races().length + 1 } : {}) }), q ? 'Angelegt, wartet auf einen freien Platz ✓' : 'Rivalität angelegt ✓');
  },
  rvEnd: t => confirm('Rivalität ohne Wertung beenden?') && w(() => set(ref(db, 'rivalries/' + t.dataset.v + '/status'), 'ended'), 'Beendet ✓'),
  rvDel: t => confirm('Rivalität wirklich löschen?') && w(() => set(ref(db, 'rivalries/' + t.dataset.v), null), 'Gelöscht ✓'),
  rvSettle: () => w(settle, 'Abgerechnet ✓'),
  rvTeam: () => confirm('Alle laufenden Team-Rivalitäten beenden?') && w(async () => { await settle(); for (const [id, rv] of Object.entries(RV)) if (rv.type === 'team' && !rv.result && !['ended', 'expired'].includes(rv.status)) { await set(ref(db, 'rivalries/' + id + '/status'), 'ended'); RV[id] = { ...rv, status: 'ended' }; } }, 'Team-Rivalitäten beendet ✓'),
  resetTel: () => {
    const r = races().find(x => x.num === +$('dsel').value);
    if (!r || !confirm(`ACHTUNG: Das löscht das KOMPLETTE Archiv von Rennen #${r.num} (alle Bestzeiten, Strategien, Strafen) und den Streckenrekord ${r.country} (${r.city}). Das lässt sich nicht rückgängig machen. Wirklich löschen?`)) return;
    return w(async () => { await set(ref(db, 'telemetryArchive/' + r.num), null); await set(ref(db, 'trackRecords/' + r.code), null); }, 'Archiv und Streckenrekord zurückgesetzt ✓');
  },
  newSeason: () => {
    if (!confirm(`Saison ${season} beenden und archivieren? Ergebnisse und Punktestand werden zurückgesetzt, die Elo bleibt.`)) return;
    return w(async () => {
      await settle();
      for (const [id, rv] of Object.entries(RV)) if (!rv.result && !['ended', 'expired'].includes(rv.status)) await set(ref(db, 'rivalries/' + id + '/status'), 'ended');
      await set(ref(db, 'seasons/' + season), { raceResults: RR, calendarCodes: cal || MASTER.map(m => m.code), endedAt: Date.now() });
      await set(ref(db, 'currentSeason'), season + 1);
      for (const p of ['raceResults', 'raceStatus', 'currentRaceNumber', 'standings']) await set(ref(db, p), null);
    }, `Saison ${season + 1} gestartet ✓`);
  }
};

document.addEventListener('click', async e => {
  const t = e.target.closest('[data-a]'); if (!t || !A[t.dataset.a]) return;
  const r = await A[t.dataset.a](t);
  if (r !== 'keep') render();
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'rsel') { rn = +t.value; render(); }
  else if (t.dataset.k && rd) rd[+t.dataset.i][t.dataset.k] = t.type === 'checkbox' ? t.checked : t.value;
  else if (t.id === 'ts') ts = t.value;
  else if (t.id === 'te') te = t.value;
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'pw') A.in().then(render); });

onAuthStateChanged(auth, u => { U = u; if (u) start(); render(); });
render();
