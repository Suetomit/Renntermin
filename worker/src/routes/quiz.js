// =====================================================================================
// routes/quiz.js - Liga-Tagesquiz: /quiz (mit Timer: 10 Sekunden, bei Presse-Fragen 20)
// =====================================================================================
// Aufgerufen vom Garten-Modul (Tab "Quiz"). Aktionen: prepare, start, answer.
// Fragen und Lösungen liegen NUR verschlüsselt in Firebase (press/daily/<Datum>/quiz),
// der Browser bekommt eine Frage erst, wenn der Fahrer sie "aufdeckt". Der Worker prüft die Zeit selbst.
// Secret: QUIZ_KEY (sonst CASINO_KEY, sonst LOTTO_KEY) - Base64 von 32 Zufallsbytes.
import { COUNTRY, F1PTS } from '../config.js';
import { berlinNow } from '../lib/time.js';
import { hashStr, seededShuffle } from '../lib/util.js';

// ---------- Liga-Tagesquiz: bis zu 3 Fragen pro Tag, nur aus Ligadaten (Rennen, Presse, Rivalitäten, Archiv) ----------
// Fragen und Lösungen liegen nur verschlüsselt in Firebase (press/daily/<Datum>/quiz = { count, enc }).
// Der Worker liefert eine Frage erst aus, wenn der Fahrer sie "aufdeckt" (Start), und wertet nur Antworten innerhalb der Zeit der jeweiligen Frage (+ Toleranz für die Netzlaufzeit).
const QUIZ_PAY = 5, QUIZ_BONUS = 5, QUIZ_COUNT = 3;
// Zeit pro Frage in Sekunden. Fragen mit längerem Text (Presse-Meldungen) bekommen mehr Zeit, Ergebnis-Fragen (Sieger, schnellste Runde, Pole ...) bleiben bei 10.
// Schlüssel = Fragen-Art (t) aus leagueQuestions: race, table, pit, rec, talk, news, newsWho, riv.  Ergänze hier z.B. talk: 20, wenn auch die Interview-Zitate länger dauern sollen.
const QUIZ_SECONDS = { news: 20, newsWho: 20 }, QUIZ_DEFAULT_S = 10;
const limMs = it => ((it && it.lim) || QUIZ_DEFAULT_S) * 1000; // Fragen eines schon angelegten Tagesquiz ohne "lim" behalten ihre 10 Sekunden
const QUIZ_VER = 2, QUIZ_GRACE_MS = 2500, QUIZ_MIN_AGE_MS = 3 * 86400000; // Zitate/Storys erst nach 3 Tagen als Frage


// ---------- Quiz-Verschlüsselung (AES-GCM, Schlüssel: QUIZ_KEY, sonst CASINO_KEY, sonst LOTTO_KEY) ----------
async function qKey(env) {
  const raw = env.QUIZ_KEY || env.CASINO_KEY || env.LOTTO_KEY;
  if (!raw) throw new Error('Das Quiz ist noch nicht eingerichtet (CASINO_KEY fehlt im Worker).');
  return crypto.subtle.importKey('raw', Uint8Array.from(atob(raw), c => c.charCodeAt(0)), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function qSeal(env, obj, aad) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(aad) }, await qKey(env), new TextEncoder().encode(JSON.stringify(obj))));
  const o = new Uint8Array(12 + ct.length); o.set(iv); o.set(ct, 12);
  return btoa(String.fromCharCode(...o));
}
async function qUnseal(env, s, aad) {
  const b = Uint8Array.from(atob(s), c => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12), additionalData: new TextEncoder().encode(aad) }, await qKey(env), b.slice(12))));
}

// Fragen aus den Ligadaten. Quellen: Rennergebnisse, Boxenstopps (Archiv), Streckenrekorde, Presse-Interviews, News-Texte, Rivalitäten, Tabellenführer.
// NICHT verwendet: Chat-News und Gerüchte (die sind absichtlich anonym). Fragen/Zitate, in denen ein Liga-Name vorkommt, werden verworfen.
// Rückgabe: [{ q, a, opts, h }] (a = richtige Antwort, h = Hash für die Wiederholungssperre). Ist nicht genug Material da, werden es weniger Fragen.
async function leagueQuestions(db, seed, want) {
  const [RR, rosterRaw, calRaw, RV, Qs, newsObj, TR, hist] = await Promise.all([
    db.get('raceResults'), db.get('driverRoster'), db.get('raceCalendarCodes'), db.get('rivalries'),
    db.get('press/questions'), db.get('press/news', '?orderBy=%22%24key%22&limitToLast=80'), db.get('trackRecords'), db.get('press/quizHistory'),
  ]);
  const toArr = v => (v ? (Array.isArray(v) ? v : Object.values(v)) : []).filter(Boolean);
  const roster = toArr(rosterRaw).filter(d => d.name && d.inPointsGrid !== false), cal = toArr(calRaw), codes = cal.length ? cal : Object.keys(COUNTRY);
  const hum = roster.filter(d => d.human), label = d => d.human || d.name, now = Date.now(), cands = [];
  const where = n => COUNTRY[codes[n - 1]] || `Rennen ${n}`;
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tokens = [...new Set(hum.flatMap(d => [d.human, String(d.name).split(/\s+/)[0]]).map(s => String(s).trim().toLowerCase()).filter(s => s.length >= 3))];
  const nameRe = tokens.length ? new RegExp('(?<![\\p{L}])(?:' + tokens.map(escRe).join('|') + ')s?(?![\\p{L}])', 'iu') : null;
  const mentions = t => !!nameRe && nameRe.test(String(t));
  let k = 0;
  const mk = (t, q, right, pool) => {
    k++;
    const others = seededShuffle(pool.filter(d => label(d) !== label(right)), seed + k * 7).slice(0, 3);
    if (others.length === 3) cands.push({ t, q, a: label(right), opts: seededShuffle([right, ...others].map(label), seed + k * 7 + 1) });
  };

  // 1) Rennergebnisse der letzten 6 Rennen
  const nums = Object.keys(RR || {}).map(Number).filter(n => RR[n] && Object.keys(RR[n]).length).sort((a, b) => b - a).slice(0, 6);
  for (const n of nums) {
    const res = RR[n], gp = where(n);
    const inRace = roster.filter(d => res[d.name] && String(res[d.name].pos ?? '').trim() !== '');
    if (inRace.length < 4) continue;
    const win = inRace.filter(d => String(res[d.name].pos).trim() === '1');
    if (win.length === 1) mk('race', `Wer hat den Großen Preis von ${gp} gewonnen?`, win[0], inRace);
    const fl = inRace.filter(d => res[d.name].fastestLap === true);
    if (fl.length === 1) mk('race', `Wer fuhr im Großen Preis von ${gp} die schnellste Runde?`, fl[0], inRace);
    const gaps = inRace.map(d => ({ d, g: parseFloat(String(res[d.name].qualGap ?? '').replace(',', '.')) })).filter(x => Number.isFinite(x.g)).sort((x, y) => x.g - y.g);
    if (gaps.length >= 4 && gaps[0].g <= 0.0005 && gaps[0].g < gaps[1].g) mk('race', `Wer stand in ${gp} auf der Pole Position?`, gaps[0].d, inRace);
  }
  const pts = {}; roster.forEach(d => pts[d.name] = 0);
  Object.values(RR || {}).forEach(r => Object.entries(r || {}).forEach(([n, e]) => { const p = parseInt(e && e.pos); if (F1PTS[p] && n in pts) pts[n] += F1PTS[p]; }));
  const table = [...roster].sort((x, y) => pts[y.name] - pts[x.name]);
  if (table.length >= 4 && pts[table[0].name] > pts[table[1].name]) mk('table', 'Wer führt aktuell die Fahrerwertung an?', table[0], roster);

  // 2) Boxenstopps aus dem Telemetrie-Archiv (nur Menschen, Zuordnung über den Ingame-Namen)
  const sane = s => String(s).replace(/[.#$\[\]\/]/g, '_').toLowerCase();
  const humByIng = key => { const c = sane(String(key).replace(/^(\[KI\]|_KI_)\s*/, '').trim()); return hum.find(d => d.racenet && sane(String(d.racenet).trim()) === c) || null; };
  const pits = await Promise.all(nums.map(n => db.get(`telemetryArchive/${n}/pitStops`).catch(() => null)));
  nums.forEach((n, ix) => {
    const ps = pits[ix]; if (!ps) return;
    const rows = Object.entries(ps).map(([key, v]) => ({ d: humByIng(key), c: Number(v) })).filter(x => x.d && Number.isFinite(x.c)).sort((x, y) => y.c - x.c);
    if (rows.length >= 4 && rows[0].c >= 1 && rows[0].c > rows[1].c) mk('pit', `Wer hat im Großen Preis von ${where(n)} die meisten Boxenstopps gemacht?`, rows[0].d, rows.map(x => x.d));
  });

  // 3) Streckenrekorde (nur wenn der Rekordhalter ein Mensch ist)
  Object.entries(TR || {}).forEach(([code, rec]) => {
    const h = rec && hum.find(d => d.human === rec.driver);
    if (h && COUNTRY[code]) mk('rec', `Wer hält den Streckenrekord in ${COUNTRY[code]}?`, h, hum);
  });

  // 4) Presse-Interviews: wer hat so geantwortet? (keine Chat-Gerüchte, mindestens 3 Tage alt, ohne Namen im Text)
  const excerpt = txt => { const t = String(txt).replace(/\s+/g, ' ').trim(); if (t.length <= 120) return t; const cut = t.slice(0, 120), sp = cut.lastIndexOf(' '); return (sp > 60 ? cut.slice(0, sp) : cut) + ' …'; };
  Object.values(Qs || {}).forEach(q => {
    if (!q || q.status !== 'beantwortet' || q.source === 'chat' || !q.answer || !q.answeredTs || now - q.answeredTs < QUIZ_MIN_AGE_MS) return;
    const d = hum.find(x => x.human === q.driver); if (!d) return;
    const ex = excerpt(q.answer);
    if (ex.length < 25 || mentions(q.question) || mentions(ex)) return;
    mk('talk', `Wer hat auf Lättis Frage „${String(q.question).slice(0, 200)}“ geantwortet: „${ex}“`, d, hum);
  });

  // 5) News-Texte: (a) welche Schlagzeile gehört zu diesem Text? (b) um welchen Fahrer geht es in der Meldung? (mindestens 3 Tage alt; keine Lotto-/Predict-Meldungen)
  const perRe = d => { const t = [...new Set([d.human, String(d.name).split(/\s+/)[0]].map(s => String(s).trim().toLowerCase()).filter(s => s.length >= 3))]; return new RegExp('(?<![\\p{L}])(?:' + t.map(escRe).join('|') + ')s?(?![\\p{L}])', 'iu'); };
  const humRe = hum.map(d => [d, perRe(d)]);
  const allTitles = [...new Set(Object.values(newsObj || {}).filter(n => n && n.title).map(n => String(n.title).trim()))];
  Object.values(newsObj || {}).filter(n => n && n.title && n.text && n.ts && !['lotto', 'predict'].includes(n.source) && now - n.ts >= QUIZ_MIN_AGE_MS).forEach(n => {
    const title = String(n.title).trim(), text = String(n.text), ex = excerpt(text);
    if (ex.length >= 40 && !ex.includes(title)) {
      const others = seededShuffle(allTitles.filter(t => t !== title), seed + (++k) * 7).slice(0, 3);
      if (others.length === 3) cands.push({ t: 'news', q: `Welche Schlagzeile gehört zu dieser Meldung: „${ex}“?`, a: title, opts: seededShuffle([title, ...others], seed + k * 7 + 1) });
    }
    if (!mentions(title)) {
      const named = humRe.filter(([, re]) => re.test(text)).map(([d]) => d);
      if (named.length === 1) mk('newsWho', `Um welchen Fahrer geht es in der Meldung „${title}“?`, named[0], hum);
    }
  });

  // 6) Rivalitäten: wer hat das Duell gewonnen?
  Object.values(RV || {}).forEach(rv => {
    const r = rv && rv.status === 'finished' && rv.result; if (!r || !r.winner) return;
    const w = roster.find(d => d.name === r.winner), l = roster.find(d => d.name === (r.winner === rv.a ? rv.b : rv.a));
    if (!w || !l) return;
    mk('riv', `Wer hat das Rivalitätsduell gegen ${label(l)} gewonnen?`, w, (w.human ? hum : roster).filter(d => d.name !== l.name));
  });

  // Auswahl: frische Fragen zuerst (nicht in den letzten 30 Tagen gestellt), möglichst verschiedene Arten, erst danach Wiederholungen
  const used = hist || {}, hk = c => 'h' + hashStr(c.q), shuffled = seededShuffle(cands, seed + 77);
  const fr = shuffled.filter(c => !used[hk(c)]), st = shuffled.filter(c => used[hk(c)]), picked = [], seen = new Set();
  const take = (list, byType) => { for (const c of list) { if (picked.length >= want) return; if (picked.includes(c) || (byType && seen.has(c.t))) continue; picked.push(c); seen.add(c.t); } };
  take(fr, true); take(fr, false); take(st, true); take(st, false);
  return picked.map(c => ({ q: c.q, a: c.a, opts: c.opts, h: hk(c), lim: QUIZ_SECONDS[c.t] || QUIZ_DEFAULT_S }));
}

// Legt die Fragen des Tages einmal an. In Firebase steht nur { count, enc } (verschlüsselt), keine Frage und keine Lösung im Klartext.
export async function ensureQuiz(env, db, date) {
  const ex = await db.get(`press/daily/${date}/quiz`);
  if (ex && ex.enc) return ex;                       // ein altes Quiz im Klartext (ohne enc) wird dabei ersetzt
  const items = await leagueQuestions(db, hashStr(date), QUIZ_COUNT); // Fehler nicht verschlucken, sonst würde ein leeres Quiz für den ganzen Tag gespeichert
  // lim = Sekunden je Frage, bewusst unverschlüsselt: das Frontend braucht sie für Anzeige und Balken, verrät aber nichts über Frage oder Antwort
  const qz = { v: QUIZ_VER, count: items.length, lim: items.map(i => i.lim), enc: await qSeal(env, items, `quiz|${date}`), ts: Date.now() };
  const res = await db.mutate(`press/daily/${date}/quiz`, cur => (cur && cur.enc ? { next: cur, out: cur } : { next: qz, out: qz }));
  if (res === qz && items.length) { // nur der Request, der das Quiz angelegt hat, merkt sich die Fragen (Wiederholungssperre)
    try {
      const cutoff = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
      await db.mutate('press/quizHistory', cur => {
        const h = { ...(cur || {}) };
        Object.keys(h).forEach(x => { if (String(h[x]) < cutoff) delete h[x]; });
        items.forEach(i => { h[i.h] = date; });
        return { next: h, out: true };
      });
    } catch (e) { /* nice-to-have */ }
  }
  return res;
}

// Route /quiz. Aktionen: prepare (Fragen anlegen), start (Frage aufdecken, Timer läuft), answer (antworten, auch mit timeout:true)
export async function quiz(env, db, d, b) {
  const { date } = berlinNow();
  const qz = await ensureQuiz(env, db, date), act = String(b.action || 'prepare');
  if (act === 'prepare') return { ready: true, count: qz.count };
  if (act !== 'start' && act !== 'answer') throw new Error('Unbekannte Quiz-Aktion.');
  const items = await qUnseal(env, qz.enc, `quiz|${date}`), i = parseInt(b.index, 10), item = items[i];
  if (!item) throw new Error('Unbekannte Frage.');
  const key = 'q' + i;
  // Zustand im Garten-Knoten: r = Ergebnis je Frage (nur ok/to, nie die Antwort), s = Startzeit je Frage. Ein Quiz anderer Version/anderen Tages wird zurückgesetzt.
  const fresh = g => {
    g = g || { points: 0, total: 0, streak: 0 };
    if (!g.quiz || g.quiz.date !== date || g.quiz.v !== QUIZ_VER) g.quiz = { date, v: QUIZ_VER, r: {}, s: {} };
    g.quiz.r = g.quiz.r || {}; g.quiz.s = g.quiz.s || {};
    return g;
  };

  if (act === 'start') {
    return db.mutate(`press/garden/${d}`, g => {
      g = fresh(g);
      const st = g.quiz, now = Date.now();
      if (st.r[key]) throw new Error('Diese Frage hast du heute schon beantwortet.');
      for (let j = 0; j < i; j++) { // nur die nächste Frage ist startbar
        const kj = 'q' + j;
        if (!st.r[kj] && !(st.s[kj] && now > st.s[kj] + limMs(items[j]) + QUIZ_GRACE_MS)) throw new Error('Beantworte zuerst die vorherige Frage.');
      }
      if (!st.s[key]) st.s[key] = now;                   // bleibt bei erneutem Aufdecken (Neuladen) unverändert
      if (now > st.s[key] + limMs(item) + QUIZ_GRACE_MS) { st.r[key] = { ok: false, to: true }; return { next: g, out: { expired: true } }; }
      // Antworten pro Fahrer anders mischen: "ich nehme die zweite" hilft niemandem
      return { next: g, out: { q: item.q, opts: seededShuffle(item.opts, hashStr(date + d) + i * 13), startTs: st.s[key], now, limit: limMs(item) / 1000 } };
    });
  }

  const pick = String(b.answer || '').slice(0, 200);
  return db.mutate(`press/garden/${d}`, g => {
    g = fresh(g);
    const st = g.quiz, now = Date.now();
    if (st.r[key]) throw new Error('Diese Frage hast du heute schon beantwortet.');
    if (!st.s[key]) throw new Error('Decke die Frage zuerst auf.');
    const late = b.timeout === true || now > st.s[key] + limMs(item) + QUIZ_GRACE_MS; // der Server entscheidet, der Countdown im Browser ist nur Anzeige
    if (!late && !item.opts.includes(pick)) throw new Error('Ungültige Antwort.');
    const ok = !late && pick === item.a;
    st.r[key] = late ? { ok: false, to: true } : { ok };
    const bonus = items.length > 1 && items.every((_, j) => st.r['q' + j] && st.r['q' + j].ok);
    const gain = (ok ? QUIZ_PAY : 0) + (bonus ? QUIZ_BONUS : 0);
    g.points = (g.points || 0) + gain; g.total = (g.total || 0) + gain;
    return { next: g, out: { correct: ok, timeout: late, right: late ? undefined : item.a, gain, bonus, points: g.points } };
  });
}
