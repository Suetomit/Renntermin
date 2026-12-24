// =====================================================================================
// js/site/main.js - Hauptseite (index.html): Start, Termin, Wertung, Stats, Rennen, Live
// =====================================================================================
// So hängt es zusammen: Diese Datei liest die Daten LIVE direkt aus Firebase (siehe ganz unten, "on(...)") und baut daraus
// per JavaScript die Ansichten. Nur wenige Dinge schreibt sie direkt zurück (Termine, "Kann nicht", Streckenrekorde).
// Alles mit Gurkenpunkten, Karten, Lotto und Lätti läuft NICHT hier, sondern in js/garden/ und js/press/ über den Cloudflare-Worker.
// Adressen/Zugang: js/config.js. Teamfarben, Kalender, Punktetabelle: js/shared/constants.js.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import { getDatabase, ref, onValue, set } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import * as RL from '../shared/rivalry.js';
import { FIREBASE_CONFIG } from '../config.js';
import { TC, F1, MASTER, HELM, DEF } from '../shared/constants.js';
import { img } from '../shared/assets.js';
import * as TM from '../shared/termine.mjs';

const app = initializeApp(FIREBASE_CONFIG);
const db = getDatabase(app);


let S = { persons: [], list: [], date: null, start: null, end: null };
let RR = {}, RS = {}, TR = {}, roster = DEF, cal = null, TA = {}, openRace = null, rdFlag = false, DS = {}, DC = {}, RV = {}, RN = {};
let view = 'home', me = '', sel = [], tm = {}, wt = 'd', sv = 'elo', msg = '', SA = {}, LT = null, rvA = '', rvB = '';

const toArr = v => v ? (Array.isArray(v) ? v : Object.values(v)) : [];
const nm = d => d.human || d.name;
const av = d => d.photo ? `<img class="av" src="${img(d.photo)}" alt="" onerror="this.remove()">` : '';
const gridR = () => roster.filter(RL.inGrid);
const humans = () => gridR().filter(d => d.human);
const races = () => {
  const codes = cal && cal.length ? cal : MASTER.map(r => r.code);
  return codes.map((c, i) => ({ ...MASTER.find(r => r.code === c), num: i + 1 })).filter(r => r.code);
};
const isDone = r => !!RS[r.num];
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fmtLong = s => new Date(s + 'T00:00:00').toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtShort = s => new Date(s + 'T00:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
const flag = cc => `<img class="flag" src="https://flagcdn.com/w40/${cc}.png" alt="">`;


// ==================== WERTUNG: Fahrer- und Teamwertung aus den Rennergebnissen ====================
function standings() {
  const m = {};
  gridR().forEach(d => m[d.name] = 0);
  Object.values(RR).forEach(r => Object.entries(r || {}).forEach(([n, e]) => {
    const p = parseInt(e && e.pos);
    if (F1[p] && n in m) m[n] += F1[p];
  }));
  return gridR().map(d => ({ ...d, pts: m[d.name] })).sort((a, b) => b.pts - a.pts || a.name.localeCompare(b.name));
}
function teamStandings() {
  const t = {};
  standings().forEach(d => t[d.team] = (t[d.team] || 0) + d.pts);
  return Object.entries(t).sort((a, b) => b[1] - a[1]);
}
function winnerOf(r) {
  const hit = Object.entries(RR[r.num] || {}).find(([, e]) => e && String(e.pos).trim() === '1');
  const d = hit && roster.find(x => x.name === hit[0]);
  return d ? nm(d) : null;
}
function enteredNames() { return S.persons.filter(p => p.slots && p.slots.length).map(p => p.name); }


// ==================== ELO, KARRIERE-STATISTIK, DUELL (Kopf an Kopf) ====================
const pp = e => { const p = e && e.pos != null ? String(e.pos).trim() : ''; return /^\d+$/.test(p) ? +p : null; };
const hasPos = e => !!e && e.pos != null && String(e.pos).trim() !== '';
const qg = e => { const q = e && e.qualGap != null ? String(e.qualGap).trim() : ''; if (!q) return { h: 0 }; if (/^(dnf|dsq|dns)$/i.test(q)) return { h: 1, dnf: 1 }; const g = parseFloat(q.replace(',', '.')); return isNaN(g) ? { h: 0 } : { h: 1, g }; };
const chrono = () => {
  const l = [], ks = o => Object.keys(o).map(Number).sort((a, b) => a - b);
  ks(SA).forEach(n => { const r = (SA[n] && SA[n].raceResults) || {}; ks(r).forEach(k => l.push(r[k])); });
  ks(RR).forEach(k => l.push(RR[k]));
  return l;
};
function elo() {
  const H = humans(), E = {}, hist = {};
  H.forEach(d => { E[d.name] = 1000; hist[d.name] = [1000]; });
  chrono().forEach(res => {
    if (!res) return;
    const en = H.map(d => ({ n: d.name, r: res[d.name] })).filter(e => hasPos(e.r));
    if (en.length < 2) return;
    const N = en.length;
    en.forEach(e => { const p = pp(e.r); e.rk = p === null ? 99 : p; e.q = qg(e.r); });
    [...en].sort((a, b) => a.rk - b.rk).forEach((e, i) => e.rs = (N - 1 - i) / (N - 1));
    const mg = Math.max(0, ...en.filter(e => e.q.h && !e.q.dnf).map(e => e.q.g));
    en.forEach(e => { e.qs = e.q.dnf ? 0 : (!e.q.h ? .5 : (mg > 0 ? 1 - e.q.g / mg : 1)); e.c = .7 * e.rs + .3 * e.qs; });
    const dl = {}; en.forEach(e => dl[e.n] = 0);
    en.forEach(a => en.forEach(b => {
      if (a === b) return;
      const ex = 1 / (1 + 10 ** ((E[b.n] - E[a.n]) / 400)), sc = a.c > b.c ? 1 : a.c < b.c ? 0 : .5;
      dl[a.n] += 28 * (sc - ex) / (N - 1);
    }));
    en.forEach(e => { E[e.n] += dl[e.n]; hist[e.n].push(E[e.n]); });
  });
  return { E, hist };
}
function careerStats() {
  const o = {}; humans().forEach(d => o[d.name] = { s: 0, f: 0, w: 0, p: 0, b: 99, ps: 0 });
  chrono().forEach(res => { if (!res) return; humans().forEach(d => {
    const e = res[d.name]; if (!hasPos(e)) return;
    const x = o[d.name], p = pp(e); x.s++;
    if (p !== null) { x.f++; x.ps += p; if (p < x.b) x.b = p; if (p === 1) x.w++; if (p <= 3) x.p++; }
  }); });
  return o;
}
function h2h(a, b) {
  const o = { n: 0, ra: 0, rb: 0, qa: 0, qb: 0 };
  chrono().forEach(res => {
    const x = res && res[a], y = res && res[b]; if (!x || !y) return; o.n++;
    if (hasPos(x) && hasPos(y)) {
      const pa = pp(x), pb = pp(y);
      if (pa !== null && pb !== null) { if (pa < pb) o.ra++; else if (pb < pa) o.rb++; }
      else if (pa !== null) o.ra++; else if (pb !== null) o.rb++;
    }
    const qa = qg(x), qb = qg(y);
    if (qa.h && qb.h && !(qa.dnf && qb.dnf)) {
      if (qa.dnf) o.qb++; else if (qb.dnf) o.qa++; else if (qa.g < qb.g) o.qa++; else if (qb.g < qa.g) o.qb++;
    }
  });
  return o;
}
function byIng(n) {
  const c = String(n || '').replace(/^(\[KI\]|_KI_)\s*/, '').trim().toLowerCase();
  return roster.find(d => d.racenet && d.racenet.toLowerCase() === c)
    || roster.find(d => !d.human && d.name.toLowerCase() === c)
    || roster.find(d => !d.human && d.name.toLowerCase().split(' ').pop() === c) || null;
}
function crossHtml() {
  const rs = races();
  return `<table class="tbl fix"><thead><tr><th>Fahrer</th>${rs.map(r => `<th><img class="flag" src="https://flagcdn.com/w40/${r.cc}.png" alt="${r.code}" title="${r.country}"><div class="sub" style="font-size:.65rem">${r.num}</div></th>`).join('')}<th>Pkt</th></tr></thead><tbody>${standings().map(d =>
    `<tr><td>${nm(d)}</td>${rs.map(r => { const e = (RR[r.num] || {})[d.name], p = hasPos(e) ? String(e.pos).trim() : '';
      return `<td class="${e && e.fastestLap ? 'fl' : ''}">${p ? (/^\d+$/.test(p) ? p + '.' : p) : '-'}</td>`; }).join('')}<td><b>${d.pts}</b></td></tr>`).join('')}</tbody></table>`;
}

// ==================== TERMIN: automatisch bestätigen und vergangene Termine aufräumen ====================
let acBusy = false;
const asked = new Set();
async function autoConfirm() {
  const h = humans(); if (acBusy || h.length < 2) return;
  const today = iso(new Date()), list = [...S.list];
  // Jedes Zeitfenster, in dem alle können, wird ein Termin, auch ein zweiter am selben oder an einem anderen Tag
  for (const w of TM.fenster(S.persons, h.map(x => x.human))) {
    if (w.date < today || TM.ueberlappt(list, w)) continue;
    const dur = w.to - w.from, key = w.date + w.from;
    if (dur >= 90 || (dur >= 80 && !asked.has(key) && (asked.add(key), confirm(`Für den ${fmtShort(w.date)} gibt es eine Zeitspanne von ${Math.floor(dur / 60)}h ${dur % 60}min (${TM.hhmm(w.from)} bis ${TM.hhmm(w.to)} Uhr).\nSoll der Termin bestätigt werden?`))))
      list.push({ date: w.date, start: TM.hhmm(w.from), end: TM.hhmm(w.to) });
  }
  if (list.length === S.list.length) return;
  acBusy = true;
  try { await schreibeTermine(list); } catch (e) { console.error(e); }
  acBusy = false;
}
async function schreibeTermine(list) {
  for (const [k, v] of Object.entries(TM.felder(list))) await set(ref(db, 'renntermin/' + k), v);
}

let cuBusy = false;
async function cleanupPast() {
  if (cuBusy) return false;
  const today = iso(new Date()); let ch = false;
  const cnt = a => a.reduce((n, p) => n + (p.slots || []).length, 0);
  const persons = S.persons.map(p => ({ ...p, slots: (p.slots || []).filter(x => x.date >= today) })).filter(p => p.slots.length);
  cuBusy = true;
  try {
    if (cnt(persons) !== cnt(S.persons) || persons.length !== S.persons.length) { await set(ref(db, 'renntermin/persons'), persons.length ? persons : null); ch = true; }
    if (S.list.some(x => x.date < today)) { await schreibeTermine(S.list.filter(x => x.date >= today)); ch = true; }
  } catch (e) { console.error(e); }
  cuBusy = false; return ch;
}
const hasDeclined = n => { const t = DC[n]; return !!t && Date.now() - t < 14 * 864e5; };
window.addEventListener('pressNewsUpdated', () => render());

// ==================== DESIGN (aus Admin: siteSettings) und STRECKENREKORDE ====================
function applyDesign() {
  const r = document.documentElement.style, b = document.body.style, d = DS || {};
  if (d.accent) r.setProperty('--gold', d.accent); else r.removeProperty('--gold');
  r.setProperty('--card', d.bg ? 'rgba(22,39,30,.86)' : '#16271e');
  if (d.bg) {
    const a = (d.dim ?? 60) / 100;
    b.backgroundImage = `linear-gradient(rgba(14,26,20,${a}),rgba(14,26,20,${Math.min(a + .1, 1)})),url("${String(img(d.bg)).replace(/"/g, '%22')}")`;
    b.backgroundSize = 'cover'; b.backgroundPosition = 'center'; b.backgroundAttachment = 'fixed';
  } else b.backgroundImage = 'none';
}
async function syncRecords() {
  for (const k of Object.keys(TA)) {
    const fl = TA[k] && TA[k].fastestLap; if (!fl || !fl.lap_time_s) continue;
    const r = races().find(x => x.num === +k); if (!r) continue;
    const ex = TR[r.code];
    if (!ex || fl.lap_time_s < ex.time) {
      const i = byIng(fl.driver), rec = { time: fl.lap_time_s, driver: i && i.human ? i.human : fl.driver, raceNum: r.num, updatedAt: Date.now() };
      TR = { ...TR, [r.code]: rec };
      try { await set(ref(db, 'trackRecords/' + r.code), rec); } catch (e) { console.error(e); }
    }
  }
}
const fmtLap = s => s == null ? '-.---' : `${Math.floor(s / 60)}:${(s % 60).toFixed(3).padStart(6, '0')}`;
const spark = h => {
  if (h.length < 2) return '';
  const mn = Math.min(...h), mx = Math.max(...h), r = Math.max(mx - mn, 1), st = 60 / (h.length - 1);
  const pts = h.map((v, i) => `${(2 + i * st).toFixed(1)},${(20 - (v - mn) / r * 18).toFixed(1)}`).join(' ');
  return `<svg width="64" height="22" viewBox="0 0 64 22"><polyline points="${pts}" fill="none" stroke="${h[h.length - 1] >= h[0] ? '#5ee08a' : '#ff7b6b'}" stroke-width="2" stroke-linejoin="round"/></svg>`;
};
const dname = n => { const i = byIng(n); return i ? nm(i) : n; };
function archiveHtml(r, done) {
  const a = TA[r.num], rec = TR[r.code]; let h = '';
  if (rec) { const cur = a && a.fastestLap && Math.abs(a.fastestLap.lap_time_s - rec.time) < .0005; h += `<div class="note gold">🏆 Streckenrekord: <b>${dname(rec.driver)}</b> (${fmtLap(rec.time)})${cur ? ' 🎉 hier aufgestellt!' : ` <span class="sub">(Rennen ${rec.raceNum})</span>`}</div>`; }
  if (!done) return h;
  if (!a) return h + '<div class="sub">Noch kein Telemetrie-Archiv für dieses Rennen.</div>';
  if (a.fastestLap) { const i = byIng(a.fastestLap.driver); h += `<div class="note purple">⚡ Schnellste Runde: <b>${i ? nm(i) : a.fastestLap.driver}</b> (${fmtLap(a.fastestLap.lap_time_s)})</div>`; }
  return h + Object.keys(a.strategies || {}).map(n => {
    const i = byIng(n), st = a.strategies[n] || [];
    return `<div class="strat"><b>${i ? nm(i) : n}</b> <span class="sub">${(a.pitStops || {})[n] ?? 0} Boxenstopp(s)</span>${((a.pitStops || {})[n] ?? 0) > 0 && st.length <= (a.pitStops || {})[n] ? ' <span class="sub" style="color:var(--bad)">Strategie unvollständig</span>' : ''}<div>${st.map(x => `<span class="stint ${String(x.compound).toLowerCase().replace(/ /g, '')}">${x.compound} ${x.start_lap}-${x.end_lap}</span>`).join(' <span class="sub">→</span> ') || '<span class="sub">-</span>'}</div></div>`;
  }).join('');
}


// ==================== NEWS-TICKER auf der Startseite ====================
const rk = new Map(), rnd = t => { if (!rk.has(t)) rk.set(t, Math.random()); return rk.get(t); };
function extraNews() {
  const x = [], ks = Object.keys(RR).map(Number).sort((a, b) => a - b), all = chrono(), H = humans(), s0 = standings()[0];
  const byName = n => nm(roster.find(d => d.name === n) || { name: n }), top = o => Object.entries(o).sort((a, b) => b[1] - a[1])[0];
  const streak = th => { let best = null; roster.forEach(d => { let n = 0; for (let i = ks.length - 1; i >= 0; i--) { const p = pp((RR[ks[i]] || {})[d.name]); if (p !== null && p <= th) n++; else break; } if (n > 0 && (!best || n > best.n)) best = { d, n }; }); return best; };
  const ws = streak(1); if (ws && ws.n >= 2) x.push(`👑 ${nm(ws.d)} hat die letzten ${ws.n} Rennen in Folge gewonnen!`);
  const ps = streak(3); if (ps && ps.n >= 2 && (!ws || ps.n !== ws.n)) x.push(`🔥 ${nm(ps.d)} steht bei ${ps.n} Podien in Folge.`);
  const dn = {}, fl = {};
  ks.forEach(k => roster.forEach(d => { const e = (RR[k] || {})[d.name]; if (hasPos(e) && pp(e) === null) dn[d.name] = (dn[d.name] || 0) + 1; if (e && e.fastestLap === true) fl[d.name] = (fl[d.name] || 0) + 1; }));
  const dd = top(dn); if (dd && dd[1] >= 2) x.push(`💥 ${byName(dd[0])} führt die Ausfall-Statistik an: ${dd[1]} Ausfälle.`);
  const ff = top(fl); if (ff && ff[1] >= 2) x.push(`⏱️ ${byName(ff[0])} sammelt die meisten schnellsten Rennrunden: ${ff[1]}x.`);
  const qs = {}; all.forEach(res => roster.forEach(d => { const q = qg(res && res[d.name]); if (q.h && !q.dnf) (qs[d.name] = qs[d.name] || []).push(q.g); }));
  const qk = Object.entries(qs).filter(([, a]) => a.length >= 2).map(([n, a]) => [n, a.reduce((t, v) => t + v, 0) / a.length]).sort((a, b) => a[1] - b[1])[0];
  if (qk) x.push(`🎯 Quali-König: ${byName(qk[0])} mit im Schnitt ${qk[1].toFixed(3)} Sek. Rückstand zur Pole.`);
  const pl = {}; all.forEach(res => roster.forEach(d => { const p = pp(res && res[d.name]); if (p !== null) (pl[d.name] = pl[d.name] || []).push(p); }));
  let ck = null; Object.entries(pl).forEach(([n, a]) => { if (a.length < 3) return; const m = a.reduce((t, v) => t + v, 0) / a.length, sd = Math.sqrt(a.reduce((t, v) => t + (v - m) ** 2, 0) / a.length); if (!ck || sd < ck.sd) ck = { n, sd }; });
  if (ck) x.push(`🧊 Mr. Konstanz: ${byName(ck.n)} (Schwankung nur ±${ck.sd.toFixed(1)} Plätze).`);
  ks.forEach(k => { const res = RR[k] || {}, g = roster.map(d => ({ d, q: qg(res[d.name]) })).filter(e => e.q.h && !e.q.dnf).sort((a, b) => a.q.g - b.q.g)[0];
    if (g) { const e = res[g.d.name], r = races().find(r => r.num === k); if (pp(e) === 1 && e.fastestLap === true) x.push(`💎 Perfektes Wochenende: ${nm(g.d)} holte${r ? ' in ' + r.country : ''} Pole, Sieg und schnellste Runde.`); } });
  if (ks.length) { const last = ks[ks.length - 1]; roster.forEach(d => { const p = pp((RR[last] || {})[d.name]);
    if (p !== null && p <= 3 && !ks.slice(0, -1).some(k => { const q = pp((RR[k] || {})[d.name]); return q !== null && q <= 3; })) x.push(`🎉 Erstes Podium der Saison für ${nm(d)}!`); }); }
  const hr = H.length ? H[Math.floor(rnd('hr') * H.length)] : null;
  x.push(s0 && s0.pts > 0 ? `🎤 Lätti fragt ${nm(s0)}: "Wie fühlt sich die Tabellenführung an?" – "Gut, aber es ist noch nichts entschieden!"` : `🎤 Lätti im Fahrerlager: "Wer übernimmt als Nächstes die Tabellenführung?"`);
  if (hr) x.push(`🎙️ Reporterin Lätti trifft ${hr.human} an der Box: "Was ist Ihr Ziel fürs nächste Rennen?" – "Natürlich das Podium!"`);
  x.push(`🎧 Lätti trifft die Mechaniker: "Was ist das Stressigste an einem Boxenstopp?" – "Jede Zehntelsekunde zählt."`);
  return x;
}
function newsList() {
  const n = [...(window.pressNewsTicker || []), ...Object.values(RN).sort((a, b) => b.ts - a.ts).slice(0, 2).map(x => x.text)], s = standings(), rs = races();
  const last = rs.filter(isDone).pop();
  if (last) { const w = winnerOf(last); if (w) n.push(`🏁 ${w} gewinnt den GP von ${last.country}.`); }
  if (s[0] && s[0].pts > 0) {
    const gap = s[1] ? s[0].pts - s[1].pts : s[0].pts;
    n.push(s[1] && gap <= 5
      ? `🔥 Enges Titelrennen: ${nm(s[0])} führt nur ${gap} Punkte vor ${nm(s[1])}.`
      : `🏆 ${nm(s[0])} führt die Fahrerwertung mit ${s[0].pts} Punkten an.`);
  }
  const t = teamStandings();
  if (t[0] && t[0][1] > 0) n.push(`🏗️ Konstrukteurs-WM: ${t[0][0]} liegt vorn mit ${t[0][1]} Punkten.`);
  if (chrono().length && humans().length > 1) { const { E } = elo(), top = [...humans()].sort((a, b) => E[b.name] - E[a.name])[0]; n.push(`⚡ Elo-Spitzenreiter: ${top.human} mit ${Math.round(E[top.name])}.`); }
  const rec = Object.entries(TR).sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0))[0];
  if (rec) { const m = MASTER.find(r => r.code === rec[0]); if (m) n.push(`⏱️ Streckenrekord in ${m.country}: ${dname(rec[1].driver)}.`); }
  const missing = humans().filter(d => !enteredNames().includes(d.human) && !hasDeclined(d.human));
  if (missing.length && !S.date) n.push(`⏳ Es fehlen noch Termine von: ${missing.map(nm).join(', ')}.`);
  if (!n.length) n.push('Noch keine News. Sobald das erste Rennen gefahren ist, geht es hier los.');
  return n.concat(extraNews().sort((a, b) => rnd(a) - rnd(b))).slice(0, 8);
}


// ==================== ANSICHTEN (je ein Tab): Start, Termin, Wertung, Rennen ====================
function renderHome() {
  const rs = races(), nx = rs.find(r => !isDone(r)), h = humans(), got = enteredNames();
  const missing = h.filter(d => !got.includes(d.human) && !hasDeclined(d.human));
  const goLive = rdFlag || (LT && LT.sessionActive) || (S.date && Date.now() >= new Date(`${S.date}T${S.start || '14:00'}:00`).getTime());
  const wa = missing.length ? `<a class="btn ghost" style="text-decoration:none;text-align:center" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`Hallo Jungs! 🏎️ Bitte tragt noch eure Verfügbarkeit für den Gurkensöhne Cup ein:\nEs fehlen noch: ${missing.map(nm).join(', ')}`)}">📲 Per WhatsApp erinnern</a>` : '';
  let hero;
  if (nx) {
    hero = `<div class="hero" style="background-image:linear-gradient(135deg,rgba(14,26,20,.78),rgba(14,26,20,.92)),url('${img(nx.hero)}')">
      <div class="sub">Nächstes Rennen, Nr. ${nx.num} von ${rs.length}</div>
      <h1>GP ${nx.country}</h1><div class="sub">${nx.city}</div>
      ${S.date ? `<div class="when">${fmtLong(S.date)}, ${S.start || '14:00'} bis ${S.end || '18:00'} Uhr</div><div class="cd" id="cd"></div>${S.list.slice(1).map(x => `<div class="sub">Danach: ${fmtLong(x.date)}, ${x.start} bis ${x.end} Uhr</div>`).join('')}`
               : `<div class="when">Termin noch offen</div>`}
      ${S.date ? '' : `<div class="chips">${h.map(d => `<span class="chip ${got.includes(d.human) ? 'ok' : ''}">${got.includes(d.human) ? '✓' : hasDeclined(d.human) ? '🚫' : '⏳'} ${d.human}</span>`).join('')}</div>`}
      ${!S.date && missing.length ? `<button class="btn" data-a="go" data-v="termin">Verfügbarkeit eintragen</button>` : ''}
      ${wa}${goLive ? `<button class="btn livebtn" data-a="go" data-v="live">🔴 ${LT && LT.sessionActive ? 'LIVE, jetzt ansehen' : 'Go Live'}</button>` : ''}
    </div>`;
  } else {
    hero = `<div class="hero" style="background:var(--card)"><h1>Saison beendet</h1><div class="sub">Alle Rennen sind gefahren.</div></div>`;
  }
  const ld = rs.filter(isDone).pop();
  const pod = ld ? `<img class="pod" src="${img('podium-' + ld.code.toLowerCase() + '.gif')}" alt="Podium ${ld.country}" data-c="${ld.code.toLowerCase()}" onerror="const e=['jpg','jpeg','png','webp'],i=+(this.dataset.i||0);if(i<e.length){this.dataset.i=i+1;this.src='${img('podium-')}'+this.dataset.c+'.'+e[i]}else this.remove()">` : '';
  const top = standings().slice(0, 5);
  document.getElementById('homeMain').innerHTML = hero + pod + `
    <div class="card"><h2>Neueste News</h2><ul class="news">${newsList().map(x => `<li>${x}</li>`).join('')}</ul></div>
    <div class="card"><h2>Fahrerwertung, Top 5</h2>
      ${top.map((d, i) => `<div class="row"><div class="pos">${i + 1}</div><div class="bar" style="background:${TC[d.team] || '#888'}"></div>${av(d)}
        <div class="grow"><b>${nm(d)}</b><div class="sub">${d.team}</div></div><div class="pts">${d.pts}</div></div>`).join('')}
      <button class="btn ghost" data-a="go" data-v="wertung">Ganze Wertung ansehen</button></div>`;
}

function renderTermin() {
  const h = humans(), today = iso(new Date());
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const mon = new Date(t0); mon.setDate(t0.getDate() - ((t0.getDay() + 6) % 7));
  const end = new Date(t0); end.setDate(t0.getDate() + 41);
  const cells = []; for (const d = new Date(mon); d <= end || cells.length % 7; d.setDate(d.getDate() + 1)) cells.push(new Date(d));
  const map = {};
  S.persons.forEach(p => (p.slots || []).forEach(s => { if (s.date >= today) (map[s.date] = map[s.date] || []); if (!map[s.date].includes(p.name)) map[s.date].push(p.name); }));
  const ranked = Object.entries(map).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const dayRow = ([d, names]) => `<div class="row"><div class="grow"><b>${fmtShort(d)}</b>
    <div class="sub">${names.join(', ')}</div></div>${me && !names.includes(me) ? `<button class="mini" data-a="copy" data-v="${d}">+ Auch eintragen</button>` : ''}<div class="pts" style="color:${names.length === h.length ? 'var(--ok)' : 'var(--tx)'}">${names.length}/${h.length}</div></div>`;
  document.getElementById('v-termin').innerHTML = `
    ${S.date ? `<div class="card" style="border-color:var(--ok)"><h2>${S.list.length > 1 ? 'Termine stehen' : 'Termin steht'}</h2>${S.list.map(x => `<div>${fmtLong(x.date)}, ${x.start} bis ${x.end} Uhr</div>`).join('')}</div>` : ''}
    <div class="card"><h2>Verfügbarkeit eintragen</h2>
      <div class="sub" style="margin-bottom:8px">1. Wer bist du?</div>
      <div class="pick">${h.map(d => `<button class="${me === d.human ? 'on' : ''}" data-a="user" data-v="${d.human}">${enteredNames().includes(d.human) ? '✓ ' : hasDeclined(d.human) ? '🚫 ' : ''}${d.human}</button>`).join('')}</div>
      <div class="sub" style="margin-bottom:8px">2. An welchen Tagen kannst du?</div>
      <div class="cal">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(x => `<div class="sub">${x}</div>`).join('')}${cells.map((d, i) => {
        const k = iso(d), past = k < today, on = sel.includes(k), lab = d.getDate() === 1 || i === 0 ? d.toLocaleDateString('de-DE', { month: 'short' }) : '';
        return `<button class="dy${on ? ' on' : ''}" ${past ? 'disabled' : `data-a="day" data-v="${k}"`}><small>${lab}</small>${d.getDate()}</button>`; }).join('')}</div>
      <div class="sub" style="margin-bottom:8px">3. Uhrzeit pro Tag</div>
      ${sel.length ? sel.map(d => tm[d].map((t, i) => `<div class="row" style="flex-wrap:wrap"><div class="grow"><b>${i ? '2. Zeit' : fmtShort(d)}</b></div><input type="time" class="tmi" data-d="${d}" data-i="${i}" data-k="from" value="${t.from}"> bis <input type="time" class="tmi" data-d="${d}" data-i="${i}" data-k="to" value="${t.to}">${i ? `<button class="mini" data-a="weg2" data-v="${d}">✕</button>` : tm[d].length < 2 ? `<button class="mini" data-a="plus2" data-v="${d}">+ 2. Zeit</button>` : ''}</div>`).join('')).join('') : '<div class="sub">Wähle zuerst Tage aus.</div>'}
      <button class="btn" data-a="save">Speichern</button>
      <button class="btn ghost" data-a="decline">🚫 Kann diese Runde an keinem Termin</button>
      <div class="sub" style="margin-top:8px">Regel: Können 6 von 10 an einem Tag und du hast nach der Discord-Erinnerung 3 Tage lang weder Termine eingetragen noch abgesagt, wird ohne dich gefahren.</div><div class="msg">${msg}</div>
    </div>
    <div class="card"><h2>Beste Tage</h2>
      ${ranked.length ? ranked.slice(0, 3).map(dayRow).join('') : '<div class="sub">Noch keine Einträge.</div>'}
      ${ranked.length > 3 ? `<details><summary>Alle ${ranked.length} Tage anzeigen</summary>${ranked.slice(3).map(dayRow).join('')}</details>` : ''}
    </div>`;
}

function renderWertung() {
  const list = wt === 'd'
    ? standings().map(d => ({ n: nm(d), s: d.team, c: TC[d.team], p: d.pts, ph: d.photo }))
    : teamStandings().map(([t, p]) => ({ n: t, s: '', c: TC[t], p, ph: HELM[t] ? `helmet_${HELM[t]}.png` : '' }));
  document.getElementById('v-wertung').innerHTML = `
    <div class="seg"><button class="${wt === 'd' ? 'on' : ''}" data-a="wt" data-v="d">Fahrer</button><button class="${wt === 'x' ? 'on' : ''}" data-a="wt" data-v="x">Ergebnisse</button><button class="${wt === 't' ? 'on' : ''}" data-a="wt" data-v="t">Teams</button></div>
    <div class="card" ${wt === 'x' ? 'style="overflow-x:auto;padding:0"' : ''}>${wt === 'x' ? crossHtml() : list.map((x, i) => `<div class="row"><div class="pos">${i + 1}</div><div class="bar" style="background:${x.c || '#888'}"></div>${x.ph ? `<img class="av" src="${img(x.ph)}" alt="" onerror="this.remove()">` : ''}
      <div class="grow"><b>${x.n}</b>${x.s ? `<div class="sub">${x.s}</div>` : ''}</div><div class="pts">${x.p}</div></div>`).join('')}</div>`;
}

function renderRennen() {
  const rs = races(), nx = rs.find(r => !isDone(r));
  document.getElementById('v-rennen').innerHTML = `<div class="card"><h2>Rennkalender</h2>${rs.map(r => {
    const done = isDone(r), w = done ? winnerOf(r) : null, open = openRace === r.num;
    return `<div style="border-bottom:1px solid var(--line)"><div class="row" style="border:0;cursor:pointer;${done ? 'opacity:.85' : ''}" data-a="rc" data-v="${r.num}"><div class="pos sub">${r.num}</div>${flag(r.cc)}
      <div class="grow"><b style="${nx && nx.num === r.num ? 'color:var(--gold)' : ''}">${r.country}</b><div class="sub">${r.city}</div></div>
      <div class="sub">${done ? '🏁 ' + (w || 'gefahren') : (nx && nx.num === r.num ? '⚡ als Nächstes' : '')} ${open ? '▲' : '▼'}</div></div>
      ${open ? `<div style="padding:4px 0 14px"><img class="trk" src="${img(r.trk)}" data-a="lb" data-v="${img(r.trk)}" alt="Strecke ${r.country}" onerror="this.remove()">${archiveHtml(r, done)}</div>` : ''}</div>`;
  }).join('')}</div>`;
}


// ==================== RIVALEN-TAB (Rivalitäten und Ansehen) ====================
const RTYPE = { press: 'Presse', points: 'WM-Punkte', title: 'Titelkampf', team: 'Teamrivalität' };
const rctx = () => ({ RR, TA, roster: gridR(), races: races().map(r => ({ num: r.num, country: r.country, done: isDone(r) })) });

const rf = { d: '', st: 'all', ty: 'all' }; // Filter im Rivalen-Tab: Fahrer, Status, Typ
const pic = d => d.photo || (HELM[d.team] ? `helmet_${HELM[d.team]}.png` : '');
const RCAT = { active: 'Aktiv', queued: 'Wartend', done: 'Entschieden', ended: 'Beendet' };

function rivHtml() {
  const c = rctx(), full = n => roster.find(d => d.name === n) || { name: n }, col = n => TC[full(n).team] || '#888';
  const all = Object.entries(RV).filter(([, rv]) => rv).map(([id, rv]) => {
    const v = ['ended', 'expired', 'queued'].includes(rv.status) ? null : RL.rvView(c, rv);
    const cat = rv.status === 'queued' ? 'queued' : !v ? 'ended' : v.done ? 'done' : 'active';
    return { id, rv, v, cat };
  });
  const ord = { active: 0, queued: 1, done: 2, ended: 3 };
  all.sort((x, y) => ord[x.cat] - ord[y.cat] || (y.rv.createdAt || 0) - (x.rv.createdAt || 0));
  const byDrv = all.filter(({ rv }) => !rf.d || rv.a === rf.d || rv.b === rf.d);
  const items = byDrv.filter(({ rv, cat }) => (rf.st === 'all' || cat === rf.st) && (rf.ty === 'all' || rv.type === rf.ty));

  const cnt = s => byDrv.filter(x => x.cat === s).length;
  const opt = d => `<option value="${d.name}" ${rf.d === d.name ? 'selected' : ''}>${nm(d)}</option>`;
  const sopt = (v, l, cur) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`;
  const sel = 'style="min-width:0;width:100%;padding:6px;font-size:.8rem"';
  const active = rf.d || rf.st !== 'all' || rf.ty !== 'all';
  const filter = `<div style="display:grid;grid-template-columns:1.2fr 1fr 1fr${active ? ' auto' : ''};gap:6px;align-items:center;margin-bottom:12px">
    <select id="rfD" ${sel} aria-label="Fahrer"><option value="">Alle Fahrer</option>
      <optgroup label="Liga">${roster.filter(d => d.human).map(opt).join('')}</optgroup>
      <optgroup label="KI-Fahrer">${gridR().filter(d => !d.human).map(opt).join('')}</optgroup></select>
    <select id="rfS" ${sel} aria-label="Status">${sopt('all', `Alle (${byDrv.length})`, rf.st)}${Object.entries(RCAT).map(([k, l]) => sopt(k, `${l} (${cnt(k)})`, rf.st)).join('')}</select>
    <select id="rfT" ${sel} aria-label="Typ">${sopt('all', 'Alle Typen', rf.ty)}${Object.entries(RTYPE).map(([k, l]) => sopt(k, l, rf.ty)).join('')}</select>
    ${active ? '<button class="mini" data-a="rfr" aria-label="Filter zurücksetzen">✕</button>' : ''}</div>`;

  const side = (n, align, win, lose) => {
    const d = full(n), p = pic(d);
    return `<div style="display:flex;flex-direction:column;align-items:${align === 'l' ? 'flex-end' : 'flex-start'};text-align:${align === 'l' ? 'right' : 'left'};min-width:0;opacity:${lose ? .55 : 1}">
      ${p ? `<img src="${img(p)}" alt="" onerror="this.remove()" style="width:56px;height:56px;object-fit:contain;margin-bottom:4px">` : ''}
      <b style="color:${col(n)};word-break:break-word">${win ? '🥊 ' : ''}${nm(d)}</b><span class="sub" style="font-size:.72rem">${d.team || ''}</span></div>`;
  };
  const card = ({ rv, v, cat }) => {
    const st = cat === 'ended' ? (rv.status === 'expired' ? 'Verfallen, kein Platz frei geworden' : 'Beendet') : cat === 'queued' ? 'Wartet auf freien Platz, verfällt nach 2 Rennen' : cat === 'done' ? 'Entschieden' : 'Aktiv';
    const ta = v ? v.ta : 0, tb = v ? v.tb : 0, pc = Math.round(ta / Math.max(ta + tb, 1) * 100);
    const fin = v && v.done && v.winner;
    return `<div class="card">
      <div style="display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:10px">
        ${side(rv.a, 'l', fin && v.winner === rv.a, fin && v.winner !== rv.a)}
        <div style="font:800 1.7rem var(--hd);background:rgba(0,0,0,.35);border:2px solid ${fin ? 'var(--gold)' : 'var(--line)'};border-radius:12px;padding:4px 14px;white-space:nowrap">${ta} : ${tb}</div>
        ${side(rv.b, 'r', fin && v.winner === rv.b, fin && v.winner !== rv.b)}
      </div>
      <div class="sub" style="text-align:center;margin-top:8px">${RTYPE[rv.type] || 'Rivalität'}, ${st}${v && v.rows ? `, ${v.rows.length} von 3 Rennen` : ''}</div>
      <div style="display:flex;height:8px;border-radius:4px;overflow:hidden;margin:8px 0"><div style="width:${pc}%;background:${col(rv.a)}"></div><div style="width:${100 - pc}%;background:${col(rv.b)}"></div></div>
      ${v && v.done ? (v.winner ? `<div class="note gold">🥊 ${nm(full(v.winner))} gewinnt${v.ko ? ' per Knockout' : ''} und stiehlt ${v.amount} Ansehen.</div>` : '<div class="note">Unentschieden, kein Ansehen wechselt.</div>') : ''}
      ${v && v.rows && v.rows.length ? `<details><summary>Rennen im Detail</summary>${v.rows.map(r => `<div class="strat"><b>${r.country}</b> ${r.ta}:${r.tb}<div class="sub">Quali ${r.a[0]}:${r.b[0]}, schnellste Runde ${r.a[1]}:${r.b[1]}, straffrei ${r.a[2]}:${r.b[2]}, Ziel ${r.a[3]}:${r.b[3]}</div></div>`).join('')}</details>` : ''}</div>`;
  };

  const A = RL.ansehenMap(c, RV), wins = {};
  all.forEach(({ v }) => { if (v && v.done && v.winner) wins[v.winner] = (wins[v.winner] || 0) + 1; });
  const rank = [...gridR()].sort((x, y) => A[y.name] - A[x.name]);
  const empty = !all.length
    ? '<div class="card"><div class="sub">Noch keine Rivalitäten. Der Admin legt sie an oder die Presse stößt sie an.</div></div>'
    : '<div class="card"><div class="sub">Keine Rivalität passt zu diesem Filter.</div></div>';
  return (all.length ? filter : '') + (items.length ? items.map(card).join('') : empty)
    + `<div class="card"><h2>Ansehen</h2>${rank.map((d, i) => { const dv = A[d.name] - 100;
      return `<div class="row"><div class="pos">${i + 1}</div><div class="bar" style="background:${TC[d.team] || '#888'}"></div>${av(d)}<div class="grow"><b>${nm(d)}</b>${wins[d.name] ? ` <span title="Rivalitätssiege">🥊×${wins[d.name]}</span>` : ''}<div class="sub">${d.human ? d.team : 'KI, ' + d.team}</div></div>
        <div class="sub" style="color:${dv > 0 ? 'var(--ok)' : dv < 0 ? 'var(--bad)' : 'var(--mu)'}">${dv ? (dv > 0 ? '+' : '') + dv : ''}</div><div class="pts" style="width:48px">${A[d.name]}</div></div>`; }).join('')}</div>`;
}
function duelHead(a, c) {
  const one = n => {
    const d = roster.find(x => x.name === n) || {}, src = d.photo || (HELM[d.team] ? `helmet_${HELM[d.team]}.png` : '');
    return `<div>${src ? `<img src="${img(src)}" alt="" onerror="this.remove()">` : ''}<div><b style="color:${TC[d.team] || 'var(--tx)'}">${d.human || d.name || n}</b></div><div class="sub">${d.team || ''}</div></div>`;
  };
  return `<div class="dh">${one(a)}<div class="vs">VS</div>${one(c)}</div>`;
}
function renderStats() {
  const H = humans(), { E, hist } = elo(); let b = '';
  if (sv === 'riv') { b = rivHtml(); }
  else if (sv === 'elo') {
    b = `<div class="card">${[...H].sort((x, y) => E[y.name] - E[x.name]).map((d, i) => {
      const h = hist[d.name], dl = h.length > 1 ? h[h.length - 1] - h[h.length - 2] : 0;
      return `<div class="row"><div class="pos">${i + 1}</div><div class="bar" style="background:${TC[d.team] || '#888'}"></div>${av(d)}
        <div class="grow"><b>${d.human}</b><div class="sub">${d.team}, ${h.length - 1} Rennen gewertet</div></div>
        ${spark(h)}<div class="sub" style="color:${dl > 1 ? 'var(--ok)' : dl < -1 ? 'var(--bad)' : 'var(--mu)'}">${Math.abs(dl) > 1 ? (dl > 0 ? '▲ ' : '▼ ') + Math.round(Math.abs(dl)) : '–'}</div>
        <div class="pts" style="width:56px">${Math.round(E[d.name])}</div></div>`; }).join('')}</div>`;
  } else if (sv === 'car') {
    const cs = careerStats();
    b = `<div class="card" style="overflow-x:auto"><table class="tbl"><thead><tr><th>Fahrer</th><th>Starts</th><th>Siege</th><th>Podien</th><th>Bester</th><th>Ø Platz</th><th>Ausfälle</th><th>Zuverl.</th></tr></thead><tbody>${[...H].sort((x, y) => cs[y.name].w - cs[x.name].w || cs[y.name].p - cs[x.name].p).map(d => {
      const s = cs[d.name];
      return `<tr><td>${d.human}</td><td>${s.s}</td><td><b>${s.w}</b></td><td>${s.p}</td><td>${s.b < 99 ? s.b : '-'}</td><td>${s.f ? (s.ps / s.f).toFixed(1) : '-'}</td><td>${s.s - s.f}</td><td>${s.s ? Math.round(s.f / s.s * 100) + '%' : '-'}</td></tr>`; }).join('')}</tbody></table></div>`;
  } else {
    const a = rvA || H[0].name, c = rvB && rvB !== a ? rvB : (H.find(d => d.name !== a) || H[0]).name;
    const o = h2h(a, c), opt = v => H.map(d => `<option value="${d.name}" ${d.name === v ? 'selected' : ''}>${d.human}</option>`).join('');
    const c1 = TC[(roster.find(d => d.name === a) || {}).team] || '#888', c2 = TC[(roster.find(d => d.name === c) || {}).team] || '#888';
    const rw = (l, x, y) => { const pc = Math.round(x / Math.max(x + y, 1) * 100); return `<div class="row" style="border:0;padding-bottom:2px"><div class="pts" style="width:60px">${x}</div><div class="grow sub" style="text-align:center">${l}</div><div class="pts" style="width:60px;text-align:right">${y}</div></div><div style="display:flex;height:8px;border-radius:4px;overflow:hidden;margin-bottom:12px"><div style="width:${pc}%;background:${c1}"></div><div style="width:${100 - pc}%;background:${c2}"></div></div>`; };
    b = `<div class="card"><div class="pick"><select id="rvA">${opt(a)}</select><select id="rvB">${opt(c)}</select></div>${duelHead(a, c)}${o.n
      ? rw('Rennen vorn', o.ra, o.rb) + rw('Quali vorn', o.qa, o.qb) + rw('Elo', Math.round(E[a]), Math.round(E[c])) + `<div class="sub" style="margin-top:8px">Aus ${o.n} gemeinsamen Rennen, alle Saisons.</div>`
      : '<div class="sub">Noch kein gemeinsames Rennen.</div>'}</div>`;
  }
  document.getElementById('v-stats').innerHTML = `<div class="seg">${[['elo', 'Elo'], ['car', 'Karriere'], ['duel', 'Duell'], ['riv', 'Rivalen']].map(([k, l]) => `<button class="${sv === k ? 'on' : ''}" data-a="sv" data-v="${k}">${l}</button>`).join('')}</div>` + b;
}


// ==================== LIVE-TAB: Live-Karte und Live-Timing ====================
const ls = k => { try { return localStorage.getItem(k) === '1'; } catch (e) { return false; } };
let mapFlip = { x: ls('mfx'), y: ls('mfy') }, mapZ = 1, hiCar = null, mapSig = '';
const fmtMs = ms => ms > 0 ? (ms >= 60000 ? `${Math.floor(ms / 60000)}:${String(Math.floor(ms % 60000 / 1000)).padStart(2, '0')}` : `${Math.floor(ms / 1000)}`) + '.' + String(ms % 1000).padStart(3, '0') : '-.---';
function mapProj(B) {
  const pad = 30, size = 500, sx = Math.max(B.maxX - B.minX, 1), sz = Math.max(B.maxZ - B.minZ, 1), sc = (size - pad * 2) / Math.max(sx, sz);
  const ox = pad + (size - pad * 2 - sx * sc) / 2, oy = pad + (size - pad * 2 - sz * sc) / 2;
  return (x, z) => { let a = (x - B.minX) * sc, b = (z - B.minZ) * sc; if (mapFlip.x) a = sx * sc - a; if (mapFlip.y) b = sz * sc - b; return [ox + a, oy + b]; };
}
function updateMap() {
  const c = document.getElementById('lmap'), P = LT && LT.mapPositions, B = LT && LT.mapBounds;
  if (!P || !B || B.minX == null || !Object.keys(P).length) { c.innerHTML = ''; mapSig = ''; return; }
  const pt = mapProj(B), tr = LT.mapTrace || [], sig = JSON.stringify([Object.keys(P).sort(), tr.length, B, mapFlip, hiCar, mapZ]);
  if (sig !== mapSig || !c.firstChild) {
    mapSig = sig;
    const line = tr.length > 1 ? `<polyline points="${tr.map(([x, z]) => pt(x, z).map(v => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>` : '';
    const dots = Object.entries(P).map(([k, q]) => {
      const [x, y] = pt(q.x, q.z), m = LT.drivers && LT.drivers[k], i = m && byIng(m.name), col = (i && TC[i.team]) || '#888', me = +k === LT.playerCarIndex;
      const lab = i ? (i.code || nm(i).slice(0, 3).toUpperCase()) : (m ? m.pos : '?');
      return `<g id="md${k}" class="mdot" style="transform:translate(${x.toFixed(1)}px,${y.toFixed(1)}px)" data-a="hi" data-v="${k}">${hiCar === +k ? `<circle r="13" fill="none" stroke="${col}" stroke-width="2.5"/>` : ''}<circle r="${me ? 8 : 6}" fill="${col}" stroke="${me ? '#fff' : 'rgba(255,255,255,.4)'}" stroke-width="${me ? 2.5 : 1}"/><text y="-10" text-anchor="middle" class="mlab">${lab}</text></g>`;
    }).join('');
    c.innerHTML = `<div class="card"><h2>🗺️ Live Map</h2><div class="pick"><button data-a="mz" data-v="+">＋</button><button data-a="mz" data-v="-">－</button><button data-a="mz" data-v="0">Reset</button><button class="${mapFlip.x ? 'on' : ''}" data-a="mf" data-v="x">⇄ X</button><button class="${mapFlip.y ? 'on' : ''}" data-a="mf" data-v="y">⇅ Y</button>${hiCar !== null ? `<button class="on" data-a="hi" data-v="${hiCar}">✕ Hervorhebung</button>` : ''}</div>
      <div class="mapw"><svg viewBox="0 0 500 500" width="100%" height="100%"><g transform="translate(250 250) scale(${mapZ}) translate(-250 -250)">${line}${dots}</g></svg></div>
      <div class="sub" style="margin-top:6px;text-align:center">${tr.length > 1 ? 'Ideallinie aus Runde 1 deines Autos.' : 'Streckenlinie erscheint nach deiner ersten Runde.'} Auf einen Punkt oder Fahrernamen tippen zum Hervorheben. Falls die Karte verkehrt aussieht, ⇄ oder ⇅ nutzen.</div></div>`;
  } else Object.entries(P).forEach(([k, q]) => { const d = document.getElementById('md' + k); if (d) { const [x, y] = pt(q.x, q.z); d.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; } });
}
function strHtml() { const nx = races().find(r => !isDone(r)); return nx && TA[nx.num] ? `<div class="card"><h2>Strategie (Rennarchiv)</h2>${archiveHtml(nx, true)}</div>` : ''; }
function renderLive() {
  const el = document.getElementById('v-live');
  if (!document.getElementById('lt')) el.innerHTML = '<div id="lt"></div><div id="lmap"></div><div id="lstr"></div>';
  const lt = document.getElementById('lt');
  if (!LT || !LT.drivers) { lt.innerHTML = '<div class="card"><h2>Live-Timing</h2><div class="sub">Gerade läuft keine Session. Sobald jemand das Telemetrie-Skript startet, erscheint hier alles automatisch.</div></div>'; updateMap(); document.getElementById('lstr').innerHTML = strHtml(); return; }
  const ds = Object.entries(LT.drivers).filter(([, d]) => d.pos > 0).sort((a, b) => a[1].pos - b[1].pos);
  const tk = [...(LT.ticker || [])].reverse();
  lt.innerHTML = `<div class="card" style="overflow-x:auto"><h2>${LT.sessionActive ? '🔴 Live-Timing' : 'Letzte Session'}</h2>
    <table class="tbl"><thead><tr><th>Fahrer</th><th>Rd</th><th>Abstand</th><th>S1</th><th>S2</th><th>S3</th><th>Reifen</th><th>Box</th></tr></thead><tbody>${ds.map(([k, d]) => {
      const i = byIng(d.name), tag = window.gcStatusTag ? window.gcStatusTag(d) : d.stale ? ' (weg)' : (d.resultStatus === 4 || d.resultStatus === 6) ? ' (OUT)' : d.resultStatus === 5 ? ' (DSQ)' : '';
      return `<tr><td data-a="hi" data-v="${k}" style="cursor:pointer;border-left:4px solid ${(i && TC[i.team]) || '#888'}${hiCar === +k ? ';color:var(--gold)' : ''}">P${d.pos} <b>${i ? nm(i) : d.name}</b>${tag}</td><td>${d.lap ?? '-'}</td><td>${d.gapMs > 0 ? '+' + (d.gapMs / 1000).toFixed(3) : '-'}</td><td>${fmtMs(d.sector1Ms)}</td><td>${fmtMs(d.sector2Ms)}</td><td>${fmtMs(d.sector3Ms)}</td><td>${d.tyre || '?'}</td><td>${d.pitStops ?? 0}</td></tr>`; }).join('')}</table></div>
    <div class="card"><h2>Ticker</h2>${tk.length ? `<ul class="news">${tk.map(x => `<li>${x}</li>`).join('')}</ul>` : '<div class="sub">Keine Events bisher.</div>'}</div>`;
  updateMap(); document.getElementById('lstr').innerHTML = strHtml();
}

function render() {
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === 'v-' + view));
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.v === view));
  // Optional (nur Paddock-Beta): nur die sichtbare Ansicht zeichnen, sonst wie bisher alle
  for (const [v, f] of [['home', renderHome], ['termin', renderTermin], ['wertung', renderWertung], ['stats', renderStats], ['rennen', renderRennen], ['live', renderLive]]) if (!window.gcNurAktiv || view === v) f();
}


// ==================== AKTIONEN: Termin eintragen, absagen, speichern ====================
async function copyDay(d) {
  if (!me) { msg = 'Bitte zuerst deinen Namen wählen.'; return render(); }
  const p = S.persons.find(x => x.name === me), slots = ((p && p.slots) || []).filter(x => x.date !== d).concat({ date: d, from: '14:00', to: '18:00' });
  const persons = S.persons.filter(x => x.name !== me).concat({ name: me, slots });
  try { await set(ref(db, 'renntermin/persons'), persons); if (DC[me]) await set(ref(db, 'availabilityDeclined/' + me), null); ladeAuswahl(slots); msg = 'Eingetragen ✓ (14:00 bis 18:00, die Zeit kannst du oben pro Tag anpassen)'; }
  catch (e) { console.error(e); msg = 'Fehler beim Speichern.'; }
  render();
}
// Gespeicherte Zeitfenster in die Auswahl laden (bis zu zwei pro Tag)
function ladeAuswahl(slots) {
  tm = {}; (slots || []).forEach(x => (tm[x.date] = tm[x.date] || []).push({ from: x.from, to: x.to }));
  sel = Object.keys(tm).sort();
}
async function decline() {
  if (!me) { msg = 'Bitte zuerst deinen Namen wählen.'; return render(); }
  const ex = S.persons.find(p => p.name === me);
  if (ex && ex.slots && ex.slots.length) { msg = 'Du hast schon Termine eingetragen. Lösche sie zuerst, wenn du absagen willst.'; return render(); }
  try { await set(ref(db, 'availabilityDeclined/' + me), Date.now()); msg = '✅ Abgesagt, die anderen wissen Bescheid.'; me = ''; sel = []; tm = {}; }
  catch (e) { console.error(e); msg = 'Fehler beim Speichern.'; }
  render();
}
async function save() {
  if (!me) { msg = 'Bitte zuerst deinen Namen wählen.'; return render(); }
  if (!sel.length) { msg = 'Bitte mindestens einen Tag wählen.'; return render(); }
  if (sel.some(d => tm[d].some(t => !(t.from < t.to)) || (tm[d][1] && tm[d][0].from < tm[d][1].to && tm[d][1].from < tm[d][0].to))) { msg = 'Bitte Uhrzeiten prüfen: Ende nach Beginn, und die zwei Zeiten dürfen sich nicht überschneiden.'; return render(); }
  const persons = S.persons.filter(p => p.name !== me).concat({ name: me, slots: sel.flatMap(date => tm[date].map(t => ({ date, from: t.from, to: t.to }))) });
  try { await set(ref(db, 'renntermin/persons'), persons); if (DC[me]) await set(ref(db, 'availabilityDeclined/' + me), null); msg = 'Gespeichert ✓'; }
  catch (e) { console.error(e); msg = 'Speichern fehlgeschlagen. Bitte später erneut versuchen.'; }
  render();
}


// ==================== KLICKS UND EINGABEN (data-a=... an Knöpfen steuert, was passiert) ====================
document.addEventListener('click', e => {
  const t = e.target.closest('[data-a]'); if (!t) return;
  const a = t.dataset.a, v = t.dataset.v;
  if (a === 'go') { view = v; msg = ''; scrollTo(0, 0); }
  else if (a === 'user') {
    me = v; msg = '';
    const p = S.persons.find(x => x.name === v);
    ladeAuswahl(p && p.slots);
  }
  else if (a === 'day') { if (sel.includes(v)) sel = sel.filter(x => x !== v); else { sel = [...sel, v].sort(); tm[v] = tm[v] || [{ from: '14:00', to: '18:00' }]; } }
  else if (a === 'plus2') tm[v].push({ from: '19:00', to: '22:00' });
  else if (a === 'weg2') tm[v].splice(1);
  else if (a === 'wt') wt = v;
  else if (a === 'sv') sv = v;
  else if (a === 'rc') openRace = openRace === +v ? null : +v;
  else if (a === 'lb') { document.getElementById('lbi').src = v; document.getElementById('lb').classList.add('on'); return; }
  else if (a === 'lbx') { document.getElementById('lb').classList.remove('on'); return; }
  else if (a === 'save') return save();
  else if (a === 'decline') return decline();
  else if (a === 'copy') return copyDay(v);
  else if (a === 'hi') hiCar = hiCar === +v ? null : +v;
  else if (a === 'mz') mapZ = v === '0' ? 1 : Math.min(4, Math.max(1, mapZ * (v === '+' ? 1.4 : 1 / 1.4)));
  else if (a === 'mf') { mapFlip[v] = !mapFlip[v]; try { localStorage.setItem('mf' + v, mapFlip[v] ? '1' : '0'); } catch (e) { /* egal */ } }
  else if (a === 'rf') rf[t.dataset.k] = v;
  else if (a === 'rfr') Object.assign(rf, { d: '', st: 'all', ty: 'all' });
  render();
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.classList.contains('tmi') && tm[t.dataset.d]) tm[t.dataset.d][+t.dataset.i][t.dataset.k] = t.value;
  if (t.id === 'rvA') { rvA = t.value; render(); }
  if (t.id === 'rvB') { rvB = t.value; render(); }
  if (t.id === 'rfD') { rf.d = t.value; render(); }
  if (t.id === 'rfS') { rf.st = t.value; render(); }
  if (t.id === 'rfT') { rf.ty = t.value; render(); }
});

setInterval(() => {
  const el = document.getElementById('cd');
  if (!el || !S.date) return;
  const diff = new Date(`${S.date}T${S.start || '14:00'}:00`) - Date.now();
  if (diff <= 0) { el.textContent = '🏎️ Race Day!'; if (!rdFlag) { rdFlag = true; render(); } return; }
  const d = Math.floor(diff / 864e5), h = Math.floor(diff % 864e5 / 36e5), m = Math.floor(diff % 36e5 / 6e4), s = Math.floor(diff % 6e4 / 1e3);
  el.textContent = `${d}T ${h}Std ${m}Min ${s}Sek`;
}, 1000);


// ==================== FIREBASE: Daten abonnieren - bei jeder Änderung zeichnet sich die Seite neu ====================
const on = (p, f) => onValue(ref(db, p), snap => { f(snap.val()); render(); }, err => console.error(p, err));
on('renntermin', v => {
  const list = TM.liste(v);
  S = { persons: toArr(v && v.persons), list, date: list[0]?.date, start: list[0]?.start, end: list[0]?.end };
  const st = document.getElementById('st'); st.textContent = 'Live'; st.classList.add('live');
  cleanupPast().then(ch => { if (!ch) autoConfirm(); });
});
on('raceResults', v => RR = v || {});
on('seasons', v => SA = v || {});
on('liveTiming', v => LT = v);
on('raceStatus', v => RS = v || {});
on('trackRecords', v => TR = v || {});
on('telemetryArchive', v => { TA = v || {}; syncRecords(); });
on('siteSettings', v => { DS = v || {}; applyDesign(); });
on('availabilityDeclined', v => DC = v || {});
on('rivalries', v => RV = v || {});
on('rivalryNews', v => RN = v || {});
on('driverRoster', v => { const l = toArr(v); roster = l.length ? l : DEF; });
on('raceCalendarCodes', v => { const l = toArr(v); cal = l.length ? l : null; });
render();
