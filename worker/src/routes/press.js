// =====================================================================================
// routes/press.js - Lätti, die Reporterin: /story, /answer (+ gemeinsame Hilfen für das Interview in interview.js)
// =====================================================================================
// Aufgerufen vom Presse-Modul der Website (js press-module.js) per POST mit Fahrer + PIN.
// Firebase-Pfade (alle unter press/, nur dieser Worker schreibt dort):
//   press/chats/<Fahrer>     Chatverlauf mit Lätti (geschrieben von interview.js)
//   press/news               veröffentlichte Presse-News
//   press/questions          Interviewfragen (angelegt vom Worker bei Gerüchten und vom press-bot per Cron)
//   press/profiles/<Fahrer>  Charakterprofil, das Lätti aus Antworten und Chats schätzt
//   press/rivalryRequests    Anfragen für neue Rivalitäten (der rivalry-bot macht daraus echte Rivalitäten)
// Lesen aus (ohne Schreiben): raceResults, driverRoster, rivalries, rivalryNews
import { PERSONA, RIVAL_TONE, RTYPE, TONES, TRAITS, ARCHETYPE, SCORE_SCHEMA, SCORE_HELP, NEWS_Q, DEFAULT_HUMANS } from '../config.js';
import { analyze } from '../lib/gemini.js';

export async function humans(db) {
  const r = await db.get('driverRoster');
  const list = r ? (Array.isArray(r) ? r : Object.values(r)) : [];
  const m = {};
  list.filter(d => d && d.human).forEach(d => { m[d.human] = d.name; });
  return Object.keys(m).length ? m : DEFAULT_HUMANS;
}

// Kompakter Kontext: letztes Rennen aller Menschen + Profil + letzte Interview-Antworten
export async function context(db, driver) {
  const [profile, results, hm, newsObj, rivs, rnews] = await Promise.all([
    driver ? db.get(`press/profiles/${driver}`) : null, db.get('raceResults'), humans(db), db.get('press/news', NEWS_Q), db.get('rivalries'), db.get('rivalryNews'),
  ]);
  let txt = '';
  const nums = Object.keys(results || {}).map(Number).filter(n => results[n] && Object.keys(results[n]).length).sort((a, b) => b - a);
  if (nums.length) {
    const res = results[nums[0]];
    const lines = Object.entries(hm).map(([short, full]) => {
      const e = res[full]; if (!e || !String(e.pos || '').trim()) return null;
      return `${short}: ${/^\d+$/.test(String(e.pos).trim()) ? 'P' + e.pos : e.pos}${e.fastestLap ? ' (schnellste Runde)' : ''}${e.qualGap ? ', Quali +' + e.qualGap : ''}`;
    }).filter(Boolean);
    if (lines.length) txt += `Letztes Rennen (#${nums[0]}): ${lines.join('; ')}.\n`;
  }
  if (profile) {
    const top = Object.entries(profile.scores || {}).sort((a, b) => b[1] - a[1]).slice(0, 3)
      .map(([k, v]) => `${TRAITS[k] || k} ${Math.round(v * 100)}%`).join(', ');
    txt += `Profil von ${driver}: ${profile.label || '-'}; stärkste Züge: ${top || '-'}; dein Eindruck: ${profile.steckbrief || '-'}; ` +
      `Merkmale: ${(profile.traits || []).join(', ') || '-'}.\nFrühere Eindrücke: ${(profile.recent || []).slice(0, 4).map(r => r.t).join(' | ') || '-'}\n`;
  }
  // Lätti kennt ihre zuletzt veröffentlichten News (auch die aus anderen Chats), nicht aber wer sie angestoßen hat
  const newsList = Object.values(newsObj || {}).sort((a, b) => b.ts - a.ts);
  if (newsList.length) {
    txt += 'Deine zuletzt veröffentlichten Presse-News (du kennst sie und kannst darauf eingehen; verrate NIE, wer eine Meldung angestoßen hat, außer die Meldung nennt es selbst):\n' +
      newsList.map(n => `- ${n.title}: ${String(n.text || '').slice(0, 220)}`).join('\n') + '\n';
  }
  // Rivalitäten: laufende Duelle des Fahrers + die letzten Rivalitäts-Meldungen der Liga (öffentlich auf der Startseite)
  const short = full => Object.keys(hm).find(k => hm[k] === full) || full;
  const mine = Object.values(rivs || {}).filter(r => r && r.status === 'active' && (r.a === hm[driver] || r.b === hm[driver]));
  if (mine.length) {
    txt += `Laufende Rivalitäten von ${driver} (Drei-Rennen-Duelle um Ansehen): ` +
      mine.map(r => `${RTYPE[r.type] || 'Rivalität'} gegen ${short(r.a === hm[driver] ? r.b : r.a)}`).join('; ') +
      '. Du darfst darauf anspielen, erfinde aber keinen Spielstand.\n';
  }
  const rn = Object.values(rnews || {}).filter(n => n && n.text).sort((x, y) => y.ts - x.ts).slice(0, 4);
  if (rn.length) txt += 'Aktuelle Rivalitäts-Meldungen der Liga:\n' + rn.map(n => `- ${n.text}`).join('\n') + '\n';
  return txt || 'Noch kein Rennkontext vorhanden.';
}

const clamp01 = v => Math.max(0, Math.min(1, +v || 0));

// Label relativ zur Liga: zählt, wo jemand im Vergleich zu den anderen heraussticht (z-Score je Charakterzug)
function leagueLabel(p, entries) {
  const pool = entries.filter(([, x]) => x && x.scores);
  const top = Object.entries(p.scores || {}).sort((x, y) => y[1] - x[1]);
  if (pool.length < 3) return top[0] && top[0][1] >= 0.45 ? ARCHETYPE[top[0][0]] : 'Noch schwer zu fassen';
  const z = Object.keys(TRAITS).map(k => {
    const v = pool.map(([, x]) => x.scores[k] || 0), m = v.reduce((a, b) => a + b, 0) / v.length;
    const sd = Math.max(Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length), 0.05);
    return [k, ((p.scores[k] || 0) - m) / sd];
  }).sort((a, b) => b[1] - a[1]);
  if (z[0][1] < 0.4) return 'Ausgeglichen';
  return ARCHETYPE[z[0][0]] + (z[1][1] >= 0.8 ? ` & ${ARCHETYPE[z[1][0]]}` : '');
}

export async function updateProfile(db, d, a, note) {
  const p = (await db.get(`press/profiles/${d}`)) || { count: 0 };
  const sc = a.scores || {};
  p.scores = p.scores || {};
  const n = p.scoreCount || 0;
  const w = Math.max(1 / (n + 1), 0.2); // neuere Eindrücke zählen etwas mehr, ältere verblassen langsam
  Object.keys(TRAITS).forEach(k => {
    const v = clamp01(sc[k]);
    p.scores[k] = p.scores[k] === undefined ? +v.toFixed(3) : +(p.scores[k] + (v - p.scores[k]) * w).toFixed(3);
  });
  p.scoreCount = n + 1;
  p.count = (p.count || 0) + 1;
  p.traits = [...new Set([...(a.traits || []), ...(p.traits || [])])].slice(0, 6);
  p.recent = [{ t: String(note).slice(0, 200), ts: Date.now() }, ...(p.recent || [])].slice(0, 8);
  if (a.steckbrief) p.steckbrief = String(a.steckbrief).slice(0, 160);
  delete p.tones; // altes Töne-Schema (hitzig/cool/böse/nett) wird im Profil nicht mehr genutzt
  p.updatedAt = Date.now();
  const all = (await db.get('press/profiles')) || {};
  all[d] = p;
  const entries = Object.entries(all);
  p.label = leagueLabel(p, entries);
  await db.put(`press/profiles/${d}`, p);
  // Wenn sich ein Profil ändert, verschieben sich die Liga-Durchschnitte: Labels der anderen mitziehen
  for (const [n, x] of entries) {
    if (n === d || !x || !x.scores) continue;
    const l = leagueLabel(x, entries);
    if (l !== x.label) await db.put(`press/profiles/${n}/label`, l);
  }
}

export async function story(env, db, d, b) {
  const text = String(b.text || '').trim().slice(0, 1200);
  if (text.length < 20) throw new Error('Story zu kurz (mindestens 20 Zeichen).');
  const a = await analyze(env,
    `${PERSONA}\nSchreibe aus der Story von ${d} einen kurzen Presseartikel (max. 90 Wörter) im Stil eines Motorsport-Newstickers. ` +
    'Erfinde nichts dazu, was nicht in der Story steht. Antworte NUR mit JSON: {"title":"max 10 Wörter","text":"..."}', text);
  const res = await db.post('press/news', { title: String(a.title).slice(0, 120), text: String(a.text).slice(0, 900), author: d, source: 'story', ts: Date.now() });
  return { id: res.name, title: a.title };
}

export async function answer(env, db, d, b) {
  const qid = String(b.questionId || '').replace(/[.#$\[\]\/]/g, '');
  const q = await db.get(`press/questions/${qid}`);
  if (!q || q.driver !== d || q.status !== 'offen') throw new Error('Diese Frage ist nicht (mehr) offen.');
  const ans = String(b.answer || '').trim().slice(0, 800);
  if (ans.length < 3) throw new Error('Antwort ist zu kurz.');
  return evaluateAnswer(env, db, d, qid, q, ans);
}

// Wertet die Antwort auf eine Presse-Frage aus: Ton, Profil, Interview-News, ggf. Rivalitäts-Anfrage.
// Wird von /answer (Fragen-Tab) und vom Interview (wenn der Fahrer dort eine offene Frage beantwortet) genutzt.
export async function evaluateAnswer(env, db, d, qid, q, ans) {
  const a = await analyze(env,
    `${PERSONA}\nDu wertest ein Interview aus. Lätti fragte ${d}: "${q.question}". Bewerte (1) den Ton der Antwort (hitzig, cool, boese, nett jeweils 0-1, unabhängig voneinander), ` +
    `(2) die Charakterzüge. ${SCORE_HELP} Schreibe außerdem einen kurzen Zeitungsartikel über das Interview. Antworte NUR mit JSON: ` +
    `{"hitzig":0-1,"cool":0-1,"boese":0-1,"nett":0-1,${SCORE_SCHEMA},"summary":"max 12 Wörter","traits":["max 3 Stichworte"],` +
    '"steckbrief":"ein Satz (max. 20 Wörter) über seine Art, im Stil einer Reporterin","title":"Schlagzeile","text":"max 70 Wörter, Kernaussage enthalten"}',
    `Antwort von ${d}: ${ans}`);
  const tone = Object.fromEntries(TONES.map(t => [t, clamp01(a[t])]));
  await db.put(`press/questions/${qid}`, { ...q, status: 'beantwortet', answer: ans, tone, summary: String(a.summary || '').slice(0, 120), answeredTs: Date.now() });
  await updateProfile(db, d, a, `${q.question} -> ${a.summary}`);
  await db.post('press/news', { title: String(a.title).slice(0, 120), text: String(a.text).slice(0, 700), author: 'Lätti', source: 'interview', driver: d, ts: Date.now() });

  // Gerücht mit genannter Quelle + hitzige/böse Antwort -> Rivalitäts-Anfrage. Angelegt wird die Rivalität vom Rivalry-Bot
  // (der Worker darf nur unter press/ schreiben, dort liegen die Anfragen in press/rivalryRequests).
  let rival = null;
  try {
    if (q.source === 'chat' && q.from && q.from !== d && Math.max(tone.hitzig, tone.boese) >= RIVAL_TONE) {
      const hm = await humans(db);
      const fa = hm[q.from], fb = hm[d];
      const reqs = Object.values((await db.get('press/rivalryRequests')) || {});
      const dup = reqs.some(r => !r.status && ((r.a === fa && r.b === fb) || (r.a === fb && r.b === fa)));
      if (fa && fb && !dup) {
        await db.post('press/rivalryRequests', { a: fa, b: fb, type: 'press', ts: Date.now() });
        rival = q.from;
      }
    }
  } catch (e) { /* die Antwort ist schon gespeichert, die Anfrage ist nice-to-have */ }
  return { tone, summary: a.summary, rival };
}
