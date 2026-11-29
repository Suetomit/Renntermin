// =====================================================================================
// F1-PREDICT für press-worker.v3.js
// EINFÜGEN: direkt NACH dem LOTTO_W-Block (nach "})();" von LOTTO_W) und VOR "const ROUTES = ...".
// Danach 3 kleine Änderungen (siehe unten, Abschnitt "PATCHES").
//
// Datenpfade (alle unter press/, nur der Worker schreibt):
//   press/predict/<raceId>/meta        { title, season, num, lockAt, createdAt, settled? }
//   press/predict/<raceId>/questions   { q1..q10: { type:'podium'|'single', title, options:[{id,label,pts}] } }
//   press/predict/<raceId>/picks/<F>   { a:{ q1:{p1,p2,p3}, q2:'optId', ... }, twoXQuestionId?, ts }
//   press/predict/<raceId>/results     { q1:{p1,p2,p3}, q2:{correct:['optId',..]}, q5:{void:true}, ... }
//   press/predict/<raceId>/summary     { ts, scores:{F:{total,byQ,twoX}}, payouts:{F:pts}, newsDone }  (Ergebnis der Auswertung, einmalig festgeschrieben)
//   press/predictBoard/<season>/<F>    { total, races:{raceId:pts} }  Saison-Rangliste
//   press/garden/<F>/predictPaid/<raceId>  Marker "ausgezahlt" (macht die Auszahlung idempotent)
// raceId = s<Saison zweistellig>-r<Rennnr zweistellig>, z. B. s01-r07 (sortiert lexikalisch richtig)
// Optionale Worker-Variable: PREDICT_ADMINS = "Timo" (kommagetrennte Fahrernamen, Standard: Timo)
// =====================================================================================
const PREDICT_W = (() => {
const QIDS = Array.from({ length: 10 }, (_, i) => 'q' + (i + 1));
const RID_RE = /^s\d{2}-r\d{2}$/;
const pad = n => String(n).padStart(2, '0');
const raceIdOf = (season, num) => `s${pad(season)}-r${pad(num)}`;
const pth = id => `press/predict/${id}`;
const isAdmin = (env, d) => String(env.PREDICT_ADMINS || 'Timo').split(',').map(s => s.trim()).includes(d);
const slug = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'opt';
const needRace = id => { id = String(id || ''); if (!RID_RE.test(id)) throw new Error('Ungültige Renn-ID.'); return id; };

// ---------------------------------------------------------------- Validierung
function cleanQuestions(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Keine Fragen übermittelt.');
  const out = {};
  for (const q of QIDS) {
    const r = raw[q]; if (!r) continue;
    const title = String(r.title || '').trim().slice(0, 120);
    if (!title) throw new Error(`${q.toUpperCase()}: Titel fehlt.`);
    const list = Array.isArray(r.options) ? r.options : [];
    if (list.length < (q === 'q1' ? 3 : 2) || list.length > 30) throw new Error(`${q.toUpperCase()}: ${q === 'q1' ? 'mindestens 3' : 'mindestens 2'} und höchstens 30 Optionen nötig.`);
    const seen = new Set();
    const options = list.map(o => {
      const label = String(o && o.label || '').trim().slice(0, 40), pts = Number(o && o.pts);
      if (!label) throw new Error(`${q.toUpperCase()}: Eine Option hat keinen Namen.`);
      if (!Number.isInteger(pts) || pts < 0 || pts > 200) throw new Error(`${q.toUpperCase()}: Punkte bei "${label}" müssen eine ganze Zahl von 0 bis 200 sein.`);
      let id = slug(label), n = 2; while (seen.has(id)) id = slug(label) + '-' + n++;
      seen.add(id); return { id, label, pts };
    });
    out[q] = { type: q === 'q1' ? 'podium' : 'single', title, options };
  }
  if (!Object.keys(out).length) throw new Error('Mindestens eine Frage ist nötig.');
  return out;
}
const normQ = raw => Object.fromEntries(QIDS.filter(q => raw && raw[q]).map(q => [q, { type: raw[q].type, title: raw[q].title, options: arr(raw[q].options) }]));

function validateAnswer(q, v, id) {
  const ids = new Set(q.options.map(o => o.id));
  if (q.type === 'podium') {
    const s = v && typeof v === 'object' ? [v.p1, v.p2, v.p3] : null;
    if (!s || s.some(x => typeof x !== 'string' || !ids.has(x)) || new Set(s).size !== 3) throw new Error(`${id.toUpperCase()}: Bitte drei verschiedene Fahrer wählen.`);
    return { p1: v.p1, p2: v.p2, p3: v.p3 };
  }
  if (typeof v !== 'string' || !ids.has(v)) throw new Error(`${id.toUpperCase()}: Ungültige Option.`);
  return v;
}
// Ergebnisse: null = löschen, {void:true} = Frage annulliert (0 Punkte für alle), Podium {p1,p2,p3}, sonst {correct:[ids]} (mehrere erlaubt, z. B. Gleichstand)
function cleanResults(Q, raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Keine Ergebnisse übermittelt.');
  const out = {};
  for (const [id, v] of Object.entries(raw)) {
    const q = Q[id]; if (!q) throw new Error(`Unbekannte Frage ${id}.`);
    if (v === null) { out[id] = null; continue; }
    if (v && v.void === true) { out[id] = { void: true }; continue; }
    if (q.type === 'podium') { out[id] = validateAnswer(q, v, id); continue; }
    const ids = new Set(q.options.map(o => o.id)), c = [...new Set(Array.isArray(v && v.correct) ? v.correct : [])];
    if (!c.length || c.some(x => !ids.has(x))) throw new Error(`${id.toUpperCase()}: Bitte mindestens eine richtige Option wählen oder die Frage annullieren.`);
    out[id] = { correct: c };
  }
  return out;
}
const normR = raw => Object.fromEntries(Object.entries(raw || {}).map(([k, v]) => [k, v && v.void ? { void: true } : v && v.correct !== undefined ? { correct: arr(v.correct) } : v]));

// ---------------------------------------------------------------- Auswertung (rein)
// Podium: jeder getippte Fahrer, der in den echten Top 3 landet, gibt SEINE Punkte; steht er exakt auf dem getippten Platz, zählen sie doppelt.
// Einzelfrage: richtig = Punkte der gewählten Option. Annulliert / kein Tipp / ungültiger Tipp = 0.
// 2X-Chip: verdoppelt die Gesamtpunkte der einen Frage (bei Q1 also Summe aus Top-3- und Exakt-Punkten).
function scoreQ(q, a, res) {
  const pts = id => { const o = q.options.find(x => x.id === id); return o ? o.pts : 0; };
  if (!res || res.void || a === undefined || a === null) return { pts: 0, hit: false };
  if (q.type === 'podium') {
    const actual = [res.p1, res.p2, res.p3]; let total = 0, exact = 0, inTop = 0;
    ['p1', 'p2', 'p3'].forEach((slot, i) => {
      const dr = a && a[slot], idx = dr ? actual.indexOf(dr) : -1;
      if (idx < 0) return;
      inTop++; total += pts(dr) * (idx === i ? 2 : 1); if (idx === i) exact++;
    });
    return { pts: total, hit: inTop > 0, inTop, exact };
  }
  const hit = (res.correct || []).includes(a);
  return { pts: hit ? pts(a) : 0, hit };
}
function scorePlayer(Q, pk, R) {
  const tx = pk && pk.twoXQuestionId && Q[pk.twoXQuestionId] ? pk.twoXQuestionId : null; // ungültige ID zählt nicht
  const byQ = {}; let total = 0;
  for (const [id, q] of Object.entries(Q)) {
    const s = scoreQ(q, pk && pk.a ? pk.a[id] : null, R[id]), x2 = tx === id, p = s.pts * (x2 ? 2 : 1);
    byQ[id] = { pts: p, base: s.pts, x2, hit: !!s.hit, ...(s.inTop !== undefined ? { inTop: s.inTop, exact: s.exact } : {}) };
    total += p;
  }
  return { total, byQ, twoX: tx };
}

// ---------------------------------------------------------------- Status
async function status(env, db, d) {
  const [season, curNum, keys] = await Promise.all([db.get('currentSeason'), db.get('currentRaceNumber'), db.get('press/predict', '?shallow=true')]);
  const now = Date.now(), admin = isAdmin(env, d);
  const ids = Object.keys(keys || {}).filter(k => RID_RE.test(k)).sort().slice(-4);
  const nodes = await Promise.all(ids.map(id => db.get(pth(id))));
  const races = ids.map((id, i) => {
    const n = nodes[i]; if (!n || !n.meta || !n.questions) return null;
    const locked = now >= n.meta.lockAt, picks = n.picks || {}, settled = !!n.meta.settled;
    return {
      id, meta: n.meta, locked, settled, questions: normQ(n.questions),
      mine: picks[d] ? { a: picks[d].a || {}, twoXQuestionId: picks[d].twoXQuestionId || null } : { a: {}, twoXQuestionId: null },
      players: Object.keys(picks),
      picks: locked ? Object.fromEntries(Object.entries(picks).map(([k, v]) => [k, { a: v.a || {}, twoXQuestionId: v.twoXQuestionId || null }])) : null, // fremde Tipps erst nach dem Lock
      results: settled || admin ? normR(n.results) : null,
      summary: settled ? n.summary || null : null,
      resultsDone: !!(n.summary),
    };
  }).filter(Boolean).reverse(); // neueste zuerst
  const s = season || 1;
  return {
    now, isAdmin: admin, season: s, races,
    suggest: { num: curNum || 1, id: raceIdOf(s, curNum || 1) },
    board: (await db.get(`press/predictBoard/${s}`)) || {},
  };
}

// ---------------------------------------------------------------- Tipp abgeben
async function pick(env, db, d, b) {
  const id = needRace(b.raceId), [meta, qraw] = await Promise.all([db.get(`${pth(id)}/meta`), db.get(`${pth(id)}/questions`)]);
  if (!meta || !qraw) throw new Error('Für dieses Rennen gibt es noch keine Fragen.');
  if (meta.settled) throw new Error('Dieses Rennen ist schon ausgewertet.');
  if (Date.now() >= meta.lockAt) throw new Error('Der Abgabeschluss ist vorbei, Tipps und 2X-Chip sind fest.');
  const Q = normQ(qraw), clean = {};
  const ans = b.answers && typeof b.answers === 'object' ? b.answers : {};
  for (const [q, v] of Object.entries(ans)) {
    if (!Q[q]) throw new Error(`Unbekannte Frage ${String(q).slice(0, 6)}.`);
    clean[q] = v === null ? null : validateAnswer(Q[q], v, q);
  }
  let tx; // undefined = unverändert, null = Chip entfernen
  if ('twoXQuestionId' in b) {
    tx = b.twoXQuestionId === null ? null : String(b.twoXQuestionId);
    if (tx !== null && !Q[tx]) throw new Error('Der 2X-Chip kann nur auf eine der Fragen dieses Rennens gesetzt werden.');
  }
  await db.mutate(`${pth(id)}/picks/${d}`, async cur => {
    const lock = await db.get(`${pth(id)}/meta/lockAt`);          // Lock im selben Schreibvorgang erneut prüfen (Admin kann ihn verschoben haben)
    if (Date.now() >= lock) throw new Error('Der Abgabeschluss ist gerade verstrichen.');
    const a = { ...((cur && cur.a) || {}) };
    for (const [q, v] of Object.entries(clean)) { if (v === null) delete a[q]; else a[q] = v; }
    const twoX = tx === undefined ? (cur && cur.twoXQuestionId) || null : tx;
    if (!Object.keys(a).length && !twoX) return { next: null, out: true };
    return { next: { a, ...(twoX ? { twoXQuestionId: twoX } : {}), ts: Date.now() }, out: true };
  });
  return status(env, db, d);
}

// ---------------------------------------------------------------- Admin
async function adminSave(env, db, d, b) {
  const season = (await db.get('currentSeason')) || 1, num = parseInt(b.num, 10);
  if (!(num >= 1 && num <= 30)) throw new Error('Rennnummer ungültig (1 bis 30).');
  const id = raceIdOf(season, num), now = Date.now();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.lockDate)) || !/^\d{2}:\d{2}$/.test(String(b.lockTime))) throw new Error('Bitte Lock-Datum und Uhrzeit angeben.');
  const [h, m] = b.lockTime.split(':').map(Number);
  if (h > 23 || m > 59) throw new Error('Uhrzeit ungültig.');
  const lockAt = LOTTO_W._t.atBerlin(b.lockDate, h, m);        // Europe/Berlin, sommer-/winterzeitsicher
  const title = String(b.title || '').trim().slice(0, 80) || `GP-Predict Rennen ${num}`;
  const ex = await db.get(`${pth(id)}/meta`);
  if (ex && ex.settled) throw new Error('Dieses Rennen ist schon ausgewertet.');
  const hasQ = b.questions !== undefined && b.questions !== null;
  if (ex && now >= ex.lockAt && hasQ) throw new Error('Nach dem Abgabeschluss können die Fragen nicht mehr geändert werden.');
  const questions = hasQ ? cleanQuestions(b.questions) : null;
  if (!ex && !questions) throw new Error('Für ein neues Rennen werden Fragen gebraucht.');
  await db.mutate(`${pth(id)}/meta`, cur => {
    if (cur && cur.settled) throw new Error('Dieses Rennen ist schon ausgewertet.');
    return { next: { ...(cur || {}), title, season, num, lockAt, createdAt: (cur && cur.createdAt) || now }, out: true };
  });
  if (questions) await db.put(`${pth(id)}/questions`, questions);
  return { ...(await status(env, db, d)), savedId: id };
}

async function adminResults(env, db, d, b) {
  const id = needRace(b.raceId), [meta, qraw, sum] = await Promise.all([db.get(`${pth(id)}/meta`), db.get(`${pth(id)}/questions`), db.get(`${pth(id)}/summary`)]);
  if (!meta || !qraw) throw new Error('Rennen nicht gefunden.');
  if (Date.now() < meta.lockAt) throw new Error('Ergebnisse können erst nach dem Abgabeschluss eingetragen werden.');
  if (meta.settled || sum) throw new Error('Das Rennen ist ausgewertet, die Ergebnisse sind eingefroren.');
  const clean = cleanResults(normQ(qraw), b.results);
  for (const [q, v] of Object.entries(clean)) await db.put(`${pth(id)}/results/${q}`, v);
  return status(env, db, d);
}

async function adminSettle(env, db, d, b) {
  const id = needRace(b.raceId), base = pth(id);
  const [meta, qraw, rraw] = await Promise.all([db.get(`${base}/meta`), db.get(`${base}/questions`), db.get(`${base}/results`)]);
  if (!meta || !qraw) throw new Error('Rennen nicht gefunden.');
  if (Date.now() < meta.lockAt) throw new Error('Auswerten geht erst nach dem Abgabeschluss.');
  const Q = normQ(qraw), R = normR(rraw);
  if (!meta.settled) {
    const missing = Object.keys(Q).filter(q => !R[q]);
    if (missing.length) throw new Error(`Es fehlen noch Ergebnisse für: ${missing.map(x => x.toUpperCase()).join(', ')}.`);
  }
  // 1) Auswertung festschreiben: genau EIN Request gewinnt (ETag), alle anderen lesen das fertige Ergebnis
  const sum = await db.mutate(`${base}/summary`, async cur => {
    if (cur) return { next: cur, out: cur };
    const picks = (await db.get(`${base}/picks`)) || {}, scores = {}, payouts = {};
    for (const [dr, pk] of Object.entries(picks)) { const s = scorePlayer(Q, pk, R); scores[dr] = s; if (s.total > 0) payouts[dr] = s.total; }
    const out = { ts: Date.now(), scores, payouts, players: Object.keys(picks).length, newsDone: false };
    return { next: out, out };
  });
  // 2) Auszahlung je Fahrer, pro Fahrer und Rennen genau einmal (Marker im Garten-Knoten); ein abgebrochener Lauf wird beim erneuten Auswerten fortgesetzt
  for (const [dr, amt] of Object.entries(sum.payouts || {})) {
    await db.mutate(`press/garden/${dr}`, g => {
      g = g || { points: 0, total: 0, streak: 0 };
      if (g.predictPaid && g.predictPaid[id] !== undefined) return { next: g, out: false };
      g.points = (g.points || 0) + amt;
      const paid = { ...(g.predictPaid || {}), [id]: amt };
      Object.keys(paid).sort().slice(0, -30).forEach(k => delete paid[k]);
      g.predictPaid = paid;
      return { next: g, out: true };
    });
    // 3) Saison-Rangliste, ebenfalls idempotent
    await db.mutate(`press/predictBoard/${meta.season}/${dr}`, cur => {
      cur = cur || { total: 0, races: {} };
      if (cur.races && cur.races[id] !== undefined) return { next: cur, out: false };
      return { next: { total: (cur.total || 0) + amt, races: { ...(cur.races || {}), [id]: amt } }, out: true };
    });
  }
  // 4) Eine Meldung für die Startseite (Recht zum Posten wird per ETag vergeben)
  const best = Object.entries(sum.payouts || {}).sort((x, y) => y[1] - x[1])[0];
  if (best) {
    const mine = await db.mutate(`${base}/summary/newsDone`, cur => cur === true ? { next: true, out: false } : { next: true, out: true });
    if (mine) {
      try { await db.post('press/news', { title: `🔮 Predict: ${best[0]} liegt vorn`.slice(0, 120), text: `Beim ${meta.title} holte ${best[0]} die meisten Punkte (${best[1]}). Insgesamt tippten ${sum.players} Fahrer mit.`, author: 'Lätti', source: 'predict', ts: Date.now() }); }
      catch (e) { console.error('Predict-News:', e); }
    }
  }
  // 5) abschließen
  await db.mutate(`${base}/meta/settled`, () => ({ next: true, out: true }));
  return status(env, db, d);
}

async function predict(env, db, d, b) {
  const a = String(b.action || 'status');
  if (a === 'status') return status(env, db, d);
  if (a === 'pick') return pick(env, db, d, b);
  if (['adminSave', 'adminResults', 'adminSettle'].includes(a)) {
    if (!isAdmin(env, d)) throw new Error('Das darf nur der Admin.');
    return { adminSave, adminResults, adminSettle }[a](env, db, d, b);
  }
  throw new Error('Unbekannte Predict-Aktion.');
}
const isFree = b => String(b.action || 'status') === 'status'; // Polling zählt nicht gegen das Tageslimit
return { predict, isFree, scorePlayer, scoreQ, cleanQuestions, cleanResults };
})();

// =====================================================================================
// PATCHES (3 Stellen in press-worker.v3.js)
// 1) LIMITS: am Ende ergänzen        ->  ..., lotto: 30, predict: 150 };
// 2) ROUTES:                         ->  const ROUTES = { chat, story, answer, claim, quiz, buy, melt, ...CASINO_W.casinoRoutes, lotto: LOTTO_W.lotto, predict: PREDICT_W.predict };
// 3) im fetch-Handler die Zeile "const free = ..." ersetzen durch:
//      const free = (route === 'lotto' && LOTTO_W.isFree(b)) || (route === 'predict' && PREDICT_W.isFree(b));
// =====================================================================================
