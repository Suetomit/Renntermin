// =====================================================================================
// lib/dossier.js - Das Redaktions-Dossier: alles, was Lätti über einen Fahrer weiß
// =====================================================================================
// Bei JEDEM Interview-Aufruf baut der Worker frisch ein kompaktes Dossier (JSON) und gibt es der KI mit.
// Dadurch muss sich die KI nichts "merken", sie bekommt jedes Mal den vollen Stand:
//
//   latest_race       letztes Rennen des Fahrers: Strecke, Ziel, Quali, Teamkollege, Strafen  (aus raceResults + telemetryArchive)
//   last_quotes       frühere Versprechen/Ausreden des Fahrers                                 (press/dossier/<Fahrer>/quotes)
//   open_beef         Spitzen anderer Fahrer über ihn, die er noch nicht beantwortet hat       (press/dossier/<Fahrer>/beef)
//   unanswered_hooks  offene Themen: Post-Race-Frage des Bots, Rennthemen, Meisterschaft       (berechnet + press/questions)
//   season / season_form / head_to_head   Saisonstand, letzte Rennen, Duell-Bilanz gegen Teamkollege und andere Menschen
//                     (damit Lätti Trends und Vergleiche mit ZAHLEN belegen kann und nicht aus einem einzigen Rennen verallgemeinert)
//
// Zusätzlich entsteht die "Agenda": alle Themen in fester Reihenfolge (Stichelei > Briefing-Frage > Rennen > alte Zitate > Meisterschaft).
// Der Worker (nicht die KI) entscheidet, welches Thema gerade dran ist und welches als Nächstes kommt.
//
// Firebase-Pfade (nur der Worker schreibt):
//   press/dossier/<Fahrer>/quotes/<id>   { t, ts, race, checked? }
//   press/dossier/<Fahrer>/beef/<id>     { hook, from (nur wenn die Quelle genannt werden darf), ts, status: 'open'|'used', qid? }
//   press/dossier/<Fahrer>/done/<hookId> Zeitstempel: dieses berechnete Thema wurde schon besprochen
import { COUNTRY, F1PTS, DEFAULT_HUMANS, INTERVIEW } from '../config.js';
import { arr } from './util.js';
import { berlinNow } from './time.js';

const DAY = 86400000;
const hasPos = e => !!e && e.pos != null && String(e.pos).trim() !== '';
const posNum = e => { const p = hasPos(e) ? String(e.pos).trim() : ''; return /^\d+$/.test(p) ? +p : null; };
const gapOf = e => { const q = e && e.qualGap != null ? String(e.qualGap).trim() : ''; if (!q || /^(dnf|dsq|dns)$/i.test(q)) return null; const g = parseFloat(q.replace(',', '.')); return isNaN(g) ? null : g; };
const fbKey = s => String(s || '').replace(/[.#$\[\]\/]/g, '_'); // wie sanitize_firebase_key im Telemetrie-Skript
const days = ts => Math.max(0, Math.floor((Date.now() - (ts || 0)) / DAY));
const fin = e => posNum(e) ? 'P' + posNum(e) : (hasPos(e) ? String(e.pos).trim() : 'kein Ergebnis');

// Form und Duell-Bilanz über die ganze Saison (raceResults): letzte 6 Rennen + Bilanz gegen Teamkollege und alle anderen Menschen.
// "vorn" = im Ziel vor dem anderen (ein Ausfall zählt als hinten, wenn der andere ins Ziel kam; beide ohne Ziel = kein Vergleich).
function formInfo(RR, roster, cal, me) {
  const nums = Object.keys(RR || {}).map(Number).filter(n => RR[n] && hasPos(RR[n][me.name])).sort((a, b) => a - b);
  const season_form = nums.slice(-6).map(n => ({ race_nr: n, track: COUNTRY[cal[n - 1]] || `Rennen ${n}`, finish: fin(RR[n][me.name]) }));
  const opp = roster.filter(r => r.name !== me.name && (r.human || (me.team && r.team === me.team)));
  const head_to_head = opp.map(r => {
    const seq = [];
    for (const n of nums) {
      if (!hasPos(RR[n][r.name])) continue;
      const a = posNum(RR[n][me.name]), b = posNum(RR[n][r.name]);
      if (a !== null && b !== null) seq.push(a < b ? 'vorn' : 'hinten'); else if (a !== null) seq.push('vorn'); else if (b !== null) seq.push('hinten');
    }
    const ahead = seq.filter(x => x === 'vorn').length;
    return { opponent: r.human || r.name, is_teammate: !!(me.team && r.team === me.team), shared_races: seq.length, you_ahead: ahead, you_behind: seq.length - ahead, last_3: seq.slice(-3) };
  }).filter(x => x.shared_races > 0);
  return { season_form, head_to_head };
}

// Letztes Rennen, in dem der Fahrer ein Ergebnis hat, samt Rennthemen (hooks) für die Agenda
function raceInfo(RR, roster, cal, TA, me, h2h) {
  const nums = Object.keys(RR || {}).map(Number).filter(n => RR[n] && Object.keys(RR[n]).length).sort((a, b) => b - a);
  const nr = nums.find(n => hasPos(RR[n][me.name]));
  if (!nr) return { latest: null, hooks: [] };
  const res = RR[nr], e = res[me.name], track = COUNTRY[cal[nr - 1]] || `Rennen ${nr}`, p = posNum(e);
  // Quali-Platz = Rang der Quali-Abstände aller Fahrer mit Zeit (kleinster Abstand = Pole)
  const gaps = roster.filter(r => gapOf(res[r.name]) !== null).map(r => [r.name, gapOf(res[r.name])]).sort((a, b) => a[1] - b[1]);
  const qi = gaps.findIndex(x => x[0] === me.name), qPos = qi >= 0 ? qi + 1 : null;
  const tm = roster.find(r => r.team && r.team === me.team && r.name !== me.name && hasPos(res[r.name]));
  const pens = me.racenet && TA && TA[nr] && TA[nr].penalties ? +TA[nr].penalties[fbKey(me.racenet)] || 0 : 0;
  const latest = {
    race_nr: nr, track, finish: fin(e), quali_pos: qPos, quali_gap_s: gapOf(e),
    places_vs_quali: p && qPos ? qPos - p : null, fastest_lap: !!e.fastestLap,
    teammate: tm ? { name: tm.human || tm.name, is_human: !!tm.human, finish: fin(res[tm.name]) } : null,
    penalties: pens,
  };
  const hooks = [], H = (t, w, text) => hooks.push({ id: `r${nr}_${t}`, kind: 'race', w, text });
  if (p === null) H('dnf', 9, `Ergebnis "${latest.finish}" in ${track}: kein regulärer Zieleinlauf.`);
  else if (p === 1) H('win', 8, `Rennsieg in ${track}.`);
  else if (p <= 3) H('pod', 5, `Podium (${latest.finish}) in ${track}.`);
  if (latest.places_vs_quali !== null && latest.places_vs_quali >= 3) H('gain', 6, `Von Quali-Platz ${qPos} auf ${latest.finish}: ${latest.places_vs_quali} Plätze gutgemacht.`);
  if (latest.places_vs_quali !== null && latest.places_vs_quali <= -3) H('loss', 7, `Von Quali-Platz ${qPos} auf ${latest.finish}: ${-latest.places_vs_quali} Plätze verloren.`);
  const tp = tm ? posNum(res[tm.name]) : null;
  if (tm && p !== null && tp !== null && Math.abs(tp - p) >= 2) {
    const bil = (h2h || []).find(x => x.opponent === latest.teammate.name);
    H('tm', 6, `Teamkollege ${latest.teammate.name} (${tm.human ? 'Mensch' : 'KI'}) kam in ${track} ${tp > p ? (tp - p) + ' Plätze hinter dir' : (p - tp) + ' Plätze vor dir'} ins Ziel (${latest.teammate.finish} gegen ${latest.finish}).` +
      (bil ? ` Das ist ein einzelnes Rennen; Saisonbilanz gegen ihn: du vorn in ${bil.you_ahead} von ${bil.shared_races} Rennen.` : ''));
  }
  if (pens > 0) H('pen', 7, `${pens} Strafe(n) in ${track}.`);
  if (e.fastestLap) H('fl', 5, `Schnellste Rennrunde in ${track}.`);
  hooks.sort((a, b) => b.w - a.w);
  return { latest, hooks: hooks.slice(0, 3) };
}

// Fahrer-WM-Stand (Punkte aus raceResults, Punktetabelle F1PTS)
function standing(RR, roster, me, hm) {
  const pts = {}; roster.filter(r => r.inPointsGrid !== false).forEach(r => { pts[r.name] = 0; });
  for (const n of Object.keys(RR || {})) for (const [name, e] of Object.entries(RR[n] || {})) { const p = posNum(e); if (p && F1PTS[p] && name in pts) pts[name] += F1PTS[p]; }
  const list = Object.entries(pts).sort((a, b) => b[1] - a[1]), i = list.findIndex(x => x[0] === me.name);
  if (i < 0 || !list.some(x => x[1] > 0)) return null;
  const lab = full => Object.keys(hm).find(k => hm[k] === full) || full, ahead = i > 0 ? list[i - 1] : null;
  return { rank: i + 1, of: list.length, points: list[i][1], races: Object.keys(RR || {}).filter(n => RR[n] && Object.keys(RR[n]).length).length,
    gap_to_ahead: ahead ? ahead[1] - list[i][1] : null, ahead: ahead ? lab(ahead[0]) : null };
}
// Reserve-Thema: damit Lätti nie ohne Thema dasteht
function seasonHook(st) {
  if (!st) return null;
  return { id: `s_${berlinNow().date}`, kind: 'season', w: 1, text: `Fahrer-WM: Platz ${st.rank} mit ${st.points} Punkten${st.ahead ? `, ${st.gap_to_ahead} Punkte hinter ${st.ahead}` : ' (Tabellenführer)'}.` };
}

// ---------- Dossier bauen ----------
export async function buildDossier(db, d) {
  const [rosterRaw, RR, calRaw, quotes0, beef0, done0, qs] = await Promise.all([
    db.get('driverRoster'), db.get('raceResults'), db.get('raceCalendarCodes'),
    db.get(`press/dossier/${d}/quotes`), db.get(`press/dossier/${d}/beef`), db.get(`press/dossier/${d}/done`), db.get('press/questions'),
  ]);
  const roster = arr(rosterRaw).filter(r => r.name), cal = arr(calRaw);
  const hm = {}; roster.filter(r => r.human).forEach(r => { hm[r.human] = r.name; });
  const humansMap = Object.keys(hm).length ? hm : DEFAULT_HUMANS;
  const me = roster.find(r => r.human === d) || { name: humansMap[d] || d, team: null, racenet: null };
  const nums = Object.keys(RR || {}).map(Number).filter(n => RR[n] && Object.keys(RR[n]).length);
  const TA = nums.length ? { [Math.max(...nums)]: await db.get(`telemetryArchive/${Math.max(...nums)}`) } : {};
  const { season_form, head_to_head } = formInfo(RR, roster, cal, me);
  const { latest, hooks: raceHooks } = raceInfo(RR, roster, cal, TA, me, head_to_head);
  const season = standing(RR, roster, me, humansMap);

  const done = done0 || {}, now = Date.now();
  const questions = Object.entries(qs || {}).map(([id, q]) => ({ id, ...q }));
  const openQ = new Set(questions.filter(q => q.driver === d && q.status === 'offen').map(q => q.id));

  // Stichelei (beef): nur offene; hängt eine Presse-Frage dran, muss diese noch offen sein
  const beef = Object.entries(beef0 || {}).map(([id, b]) => ({ id, ...b }))
    .filter(b => (b.status || 'open') === 'open' && (!b.qid || openQ.has(b.qid))).sort((a, b) => b.ts - a.ts);
  const quotes = Object.entries(quotes0 || {}).map(([id, q]) => ({ id, ...q })).sort((a, b) => b.ts - a.ts);
  const briefing = questions.filter(q => q.driver === d && q.status === 'offen' && !beef.some(b => b.qid === q.id)).sort((a, b) => a.ts - b.ts);

  // Agenda: feste Reihenfolge, schon Besprochenes fällt heraus
  const agenda = [
    ...beef.map(b => ({ id: `b_${b.id}`, kind: 'beef', text: `${b.from ? b.from + ' behauptet' : 'Anonym im Fahrerlager'}: ${b.hook}`, ref: b.id, qid: b.qid || null })),
    ...briefing.slice(0, 1).map(q => ({ id: `q_${q.id}`, kind: 'briefing', text: `Offene Frage aus dem Post-Race-Briefing: ${q.question}`, ref: q.id, qid: q.id })),
    ...raceHooks.filter(h => !done[h.id]).map(h => ({ id: h.id, kind: 'race', text: h.text })),
    ...quotes.filter(q => !q.checked && days(q.ts) >= INTERVIEW.QUOTE_MIN_AGE_DAYS).slice(0, 2)
      .map(q => ({ id: `z_${q.id}`, kind: 'quote', text: `Frühere Aussage vor ${days(q.ts)} Tagen: "${q.t}" - eingelöst oder Ausrede?`, ref: q.id })),
  ];
  const sh = seasonHook(season);
  if (sh && !done[sh.id]) agenda.push({ id: sh.id, kind: 'season', text: sh.text });

  const dossier = {
    driver: d, team: me.team || null,
    season, season_form, head_to_head,
    latest_race: latest,
    last_quotes: quotes.slice(0, 5).map(q => ({ quote: q.t, days_ago: days(q.ts), checked: !!q.checked })),
    open_beef: beef.slice(0, 5).map(b => ({ from: b.from || 'anonym', hook: b.hook, days_ago: days(b.ts) })),
    unanswered_hooks: agenda.filter(a => ['briefing', 'race', 'season'].includes(a.kind)).map(a => ({ kind: a.kind, text: a.text })),
  };
  const teams = {}; roster.filter(r => r.human).forEach(r => { teams[r.human] = r.team || null; }); // Team je Mensch (für die Bildfarben)
  return { dossier, agenda, team: me.team || null, humansMap, teams };
}

// ---------- Gedächtnis schreiben ----------
// Versprechen/Ausrede des Fahrers merken (memory_update der KI)
export async function saveQuote(db, d, text, raceNr) {
  await db.post(`press/dossier/${d}/quotes`, { t: String(text).slice(0, 200), ts: Date.now(), race: raceNr || null });
  const all = Object.entries((await db.get(`press/dossier/${d}/quotes`)) || {}).sort((a, b) => a[1].ts - b[1].ts);
  for (const [id] of all.slice(0, Math.max(0, all.length - INTERVIEW.MAX_QUOTES))) await db.put(`press/dossier/${d}/quotes/${id}`, null); // Älteste löschen
}
// Stichelei über einen anderen Fahrer beim Ziel-Fahrer ablegen (new_beef_hook der KI). from = Name oder null (anonym)
export async function saveBeef(db, target, hook, from, qid) {
  const rec = { hook: String(hook).slice(0, 220), ts: Date.now(), status: 'open', ...(from ? { from } : {}), ...(qid ? { qid } : {}) };
  const res = await db.post(`press/dossier/${target}/beef`, rec);
  const all = Object.entries((await db.get(`press/dossier/${target}/beef`)) || {}).filter(([, b]) => (b.status || 'open') === 'open').sort((a, b) => a[1].ts - b[1].ts);
  for (const [id] of all.slice(0, Math.max(0, all.length - INTERVIEW.MAX_BEEF))) await db.put(`press/dossier/${target}/beef/${id}/status`, 'used');
  return res.name;
}
// Ein Thema der Agenda als besprochen markieren
export async function markDone(db, d, item) {
  if (!item) return;
  if (item.kind === 'beef') await db.put(`press/dossier/${d}/beef/${item.ref}/status`, 'used');
  else if (item.kind === 'quote') await db.put(`press/dossier/${d}/quotes/${item.ref}/checked`, true);
  else if (item.kind === 'race' || item.kind === 'season') await db.put(`press/dossier/${d}/done/${item.id}`, Date.now());
  // kind 'briefing': die Frage wird durch evaluateAnswer() geschlossen (status 'beantwortet')
}
