// =====================================================================================
// routes/interview.js - Lätti führt das Interview: /chat (State-Machine + Dossier + Gedächtnis)
// =====================================================================================
// Früher: Der Fahrer schrieb, Lätti antwortete mit den letzten 12 Nachrichten als einzigem Gedächtnis. Jetzt:
//   1) Bei jedem Aufruf baut der Worker ein Dossier (lib/dossier.js) und eine Agenda offener Themen.
//   2) Der WORKER zählt die Gesprächsrunden und legt fest, welche Zustände erlaubt sind; die KI wählt darunter
//        PRESSURE  nachbohren bei vager Antwort (mit Datenpunkt/Zitat)
//        PIVOT     trockener Themenwechsel zum nächsten offenen Thema (spätestens nach 2 Antworten zum selben Thema)
//        WRAP      Interview aktiv beenden (ab 4, spätestens nach 5 Antworten) mit Schlagzeile + Bild-Prompt
//   3) Die Antwort der KI ist JSON: state, message, memory_update, new_beef_hook, headline, image_prompt (+ summary = Artikeltext).
//      memory_update -> press/dossier/<Fahrer>/quotes, new_beef_hook -> press/dossier/<Ziel>/beef (und wie früher eine Frage an das Ziel).
//   4) Bei WRAP wird die Schlagzeile als News veröffentlicht; die wichtigste des Tages bekommt ein Titelblatt (lib/cover.js).
//
// Aufruf von der Website (POST /chat): { driver, pin, message }  oder  { driver, pin, start: true }  (Lätti eröffnet selbst)
// Antwort: { reply, state, turn, ended, news (Schlagzeile, falls veröffentlicht), gossip, reveal }
//
// Firebase-Pfade (nur der Worker schreibt):
//   press/session/<Fahrer>   Stand des laufenden Interviews { id, turn, topicTurns, cur, done[], ended, state, lastTs, ... }
//   press/chats/<Fahrer>     Verlauf; jede Nachricht trägt sid = Interview-ID (Lätti sieht nur Nachrichten des laufenden Interviews)
//   press/news               Schlagzeilen (source: 'interview-wrap', mit prio)
import { PERSONA, INTERVIEW, SCORE_SCHEMA, SCORE_HELP, CHAT_Q, TEAM_COLORS } from '../config.js';
import { gemini, analyze } from '../lib/gemini.js';
import { berlinNow } from '../lib/time.js';
import { context, updateProfile, evaluateAnswer } from './press.js';
import { buildDossier, saveQuote, saveBeef, markDone } from '../lib/dossier.js';
import { queueCover } from '../lib/cover.js';

const STATE_HELP = {
  PRESSURE: 'PRESSURE = Nachbohren, weil die letzte Antwort vage oder ausweichend war. Halte ihm einen konkreten Datenpunkt aus dem Dossier oder ein früheres Zitat (last_quotes) wörtlich vor.',
  PIVOT: 'PIVOT = trockener Themenwechsel (höchstens ein kurzer Halbsatz Überleitung, kein Kommentar zur Antwort) und direkt die Frage zum NÄCHSTEN THEMA.',
  WRAP: 'WRAP = Interview aktiv beenden: kein neues Thema, keine Frage, kein Dank, keine Verabschiedungsfloskel. Halte in 1-2 Sätzen fest, was von dem Gespräch bleibt, und liefere die zugespitzte Schlagzeile.',
};

// Welche Zustände darf Lätti in DIESER Antwort wählen? (Der Worker entscheidet das, nicht die KI.)
function allowedStates(S, cur, next, opener) {
  if (opener) return ['PIVOT']; // Eröffnung: Einstieg in das erste Thema
  const I = INTERVIEW;
  if (S.turn >= I.WRAP_MAX || !cur) return ['WRAP'];
  const wrapOk = S.turn >= I.WRAP_FROM || !next; // ab 4 Antworten oder wenn nichts mehr zu besprechen ist
  if (S.topicTurns >= I.PIVOT_AFTER) return next ? (wrapOk ? ['PIVOT', 'WRAP'] : ['PIVOT']) : ['WRAP'];
  const a = ['PRESSURE']; if (next) a.push('PIVOT'); if (wrapOk) a.push('WRAP');
  return a;
}

function systemPrompt({ d, dossier, ctx, S, cur, next, allowed, opener, others, scene }) {
  return `${PERSONA}\n` +
    `Du führst gerade ein Interview mit ${d}. DU bestimmst das Thema, nicht der Fahrer. Schweift er ab oder macht Smalltalk, geh in einem Satz darüber hinweg und kehr zum Thema zurück.\n` +
    `DOSSIER (JSON; nur das gilt als Fakt, erfinde nichts dazu): ${JSON.stringify(dossier)}\n` +
    `ZUSATZKONTEXT (Profil, News, Rivalitäten):\n${ctx}\n` +
    `BILDFAKTEN (nur für image_prompt): ${scene}\n` +
    `STAND: Antworten des Fahrers bisher: ${S.turn}. Antworten zum aktuellen Thema: ${S.topicTurns}.\n` +
    `AKTUELLES THEMA: ${cur ? cur.text : 'keines mehr'}\n` +
    `NÄCHSTES THEMA: ${next ? next.text : 'keines mehr'}\n` +
    (opener ? 'DIES IST DIE ERÖFFNUNG: Steig ohne Begrüßung direkt in das AKTUELLE THEMA ein.\n' : '') +
    `ERLAUBTE ZUSTÄNDE FÜR DIESE ANTWORT: ${allowed.join(' | ')}\n${allowed.map(s => '- ' + STATE_HELP[s]).join('\n')}\n` +
    'FORM UND VERGLEICHE: Aussagen über Form, Trend ("zuletzt", "in letzter Zeit"), Saisonverlauf oder den Vergleich zweier Fahrer belegst du NUR mit season, season_form und head_to_head aus dem Dossier und nennst die Zahl. ' +
    'Ein einzelnes Rennen ist kein Trend: Beziehst du dich auf ein Rennen, nenne es beim Namen der Strecke. Steht etwas nicht im Dossier, behauptest du es nicht.\n' +
    'REGELN FÜR "message": maximal 2-3 präzise Sätze plus höchstens EINE Frage, auf Deutsch, ohne Empathie-Floskeln, ohne Lob, ohne Begrüßung. ' +
    'Steht bei einer Stichelei als Absender "anonym", nenne niemals einen Absender.\n' +
    'Antworte NUR mit diesem JSON (alle Schlüssel immer vorhanden, nicht Zutreffendes = null):\n' +
    '{"state":"' + allowed.join('|') + '","message":"...",' +
    '"memory_update":null oder "ein kurzer Satz: ' + d + ' hat in seiner LETZTEN Nachricht ein neues Versprechen, eine Vorhersage oder eine Ausrede geäußert (nur dann, sonst null)",' +
    `"new_beef_hook":null oder {"target_driver":"<Vorname exakt aus: ${others.join(', ')}>","hook":"die Spitze/Behauptung von ${d} über diesen Fahrer als Aussage, ohne Quellenangabe, max. 25 Wörter (nur bei einer spielerischen, harmlosen Stichelei; bei ernsten Beleidigungen, Privatem oder Gesundheit null)"},` +
    '"headline":null oder (nur bei WRAP) "Schlagzeile, max. 12 Wörter, zugespitzt, aber durch das Gesagte belegt",' +
    '"summary":null oder (nur bei WRAP) "Artikeltext, max. 50 Wörter, nur Gesagtes, keine anonymen Quellen",' +
    '"image_prompt":null oder (nur bei WRAP) "englischer Bild-Prompt, 25-45 Wörter: EIN konkretes Motiv, das das Ereignis der Schlagzeile zeigt (nicht nur Stimmung wie Helm oder Boxengasse). ' +
    'Duell oder Streit: zwei Rennwagen Rad an Rad in den Teamfarben der beiden; Sieg: Siegerauto mit Pokal und Konfetti; Ausfall: qualmendes Auto im Kiesbett; Strafe: Wagen über der Streckengrenze, Kommissare im Hintergrund. ' +
    'Nenne Teamfarben und Strecke (siehe BILDFAKTEN). Keine Namen, kein Text, keine Logos, keine Gesichter"}';
}

const parseOut = out => { try { return JSON.parse(String(out).replace(/```json|```/g, '').trim()); } catch (e) { return null; } };
function problem(j, allowed) {
  if (!j || typeof j !== 'object') return 'keine gültige JSON-Ausgabe';
  if (!allowed.includes(j.state)) return `state "${j.state}" ist hier nicht erlaubt`;
  if (!String(j.message || '').trim()) return 'message fehlt';
  if (j.state === 'WRAP' && (!String(j.headline || '').trim() || !String(j.image_prompt || '').trim())) return 'bei WRAP fehlen headline oder image_prompt';
  return null;
}

// Fakten für das Titelblatt: Strecke und Teamfarben aller Menschen (damit das Bild zur Meldung passt)
function sceneFacts(d, dossier, teams) {
  const col = t => TEAM_COLORS[t] || 'dark green';
  const lr = dossier.latest_race;
  return `Strecke: ${lr ? lr.track : 'unbekannt'}. Teamfarben der Autos: ` + Object.entries(teams || {}).map(([h, t]) => `${h} = ${col(t)}`).join('; ') + '.';
}

// Wichtigkeit einer Interview-Schlagzeile (0-10), nach festen Regeln statt nach Gefühl der KI (Gewichte: INTERVIEW.PRIO)
function prioOf(S, latest) {
  const P = INTERVIEW.PRIO;
  let n = P.base + (S.beefUsed ? P.beefUsed : 0) + (S.newBeef ? P.newBeef : 0) + Math.min(S.quotes || 0, P.maxQuotes) * P.perQuote + ((S.pressure || 0) >= 2 ? P.pressure2 : 0);
  if (latest) {
    if (latest.finish === 'P1') n += P.win; else if (/^P[23]$/.test(latest.finish)) n += P.podium; else if (!/^P\d+$/.test(latest.finish)) n += P.dnf;
    if (latest.penalties > 0) n += P.penalty;
  }
  return Math.min(n, P.max);
}

// Stichelei -> wie früher eine Presse-Frage an den erwähnten Fahrer (max. 1 pro Fahrer alle 12 h, nie bei schon offener Frage).
// Die Antwort darauf läuft über evaluateAnswer(): Ton, Profil, News und ggf. Rivalitäts-Anfrage.
async function gossipQuestion(db, d, target, hook, reveal, ts) {
  const lastG = (await db.get(`press/lastGossip/${target}`)) || 0;
  const allQ = Object.values((await db.get('press/questions')) || {});
  if (ts - lastG <= 12 * 3600 * 1000 || allQ.some(q => q.driver === target && q.status === 'offen')) return null;
  const question = `${reveal ? d + ' behauptet' : 'Im Fahrerlager wird gemunkelt'}: ${hook} Deine Antwort?`.slice(0, 300);
  const res = await db.post('press/questions', { driver: target, question, reason: 'Gerücht aus dem Fahrerlager', status: 'offen', ts, source: 'chat', from: reveal ? d : null, pinged: false });
  await db.put(`press/lastGossip/${target}`, ts);
  return res.name;
}

export async function chat(env, db, d, b, ctx) {
  const raw = String(b.message || '').trim().slice(0, 500);
  if (!raw && !b.start) throw new Error('Nachricht ist leer.');
  const priv = /^\s*(\/privat|privat:)/i.test(raw); // "privat: ..." -> nichts davon wird gemerkt oder veröffentlicht
  const now = Date.now();
  const [dos, S0, ctxText] = await Promise.all([buildDossier(db, d), db.get(`press/session/${d}`), context(db, d)]);
  const { dossier, agenda: agenda0, team, humansMap, teams } = dos;
  const others = Object.keys(humansMap).filter(k => k !== d);

  // ---- Sitzung: neues Interview oder weiter im laufenden ----
  let S = S0, opener = false;
  if (!S || S.ended || now - (S.lastTs || 0) > INTERVIEW.SESSION_MS) {
    if (!agenda0.length) return { reply: 'Zu dir liegt aktuell nichts Neues vor. Ich melde mich nach dem nächsten Rennen.', state: 'WRAP', turn: 0, ended: true, news: null, gossip: null, reveal: false };
    S = { id: String(now), startedAt: now, turn: 0, topicTurns: 0, cur: agenda0[0].id, done: [], ended: false, pressure: 0, quotes: 0, newBeef: 0, beefUsed: 0, priv: false };
    opener = true;
  } else {
    if (!raw) throw new Error('Das Interview läuft bereits.');
    S.turn++; S.topicTurns++;
  }
  S.done = S.done || [];
  if (priv) S.priv = true;
  const agenda = agenda0.filter(a => !S.done.includes(a.id));
  const cur = agenda.find(a => a.id === S.cur) || agenda[0] || null;
  const next = cur ? agenda.find(a => a.id !== cur.id) || null : null;
  if (cur && cur.id !== S.cur) { S.cur = cur.id; if (!opener) S.topicTurns = Math.min(S.topicTurns, 1); }
  const allowed = allowedStates(S, cur, next, opener);

  // ---- KI fragen (Verlauf nur aus dem laufenden Interview) ----
  const hist = opener ? [] : Object.values((await db.get(`press/chats/${d}`, CHAT_Q)) || {}).filter(m => m.sid === S.id).sort((x, y) => x.ts - y.ts);
  const contents = hist.map(m => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: m.text }] }));
  if (contents.length && contents[0].role === 'model') contents.unshift({ role: 'user', parts: [{ text: '[Interview beginnt]' }] });
  contents.push({ role: 'user', parts: [{ text: raw || '[INTERVIEW-START] Eröffne das Interview.' }] });
  const system = systemPrompt({ d, dossier, ctx: ctxText, S, cur, next, allowed, opener, others, scene: sceneFacts(d, dossier, teams) });

  let out = await gemini(env, system, contents, true, 0.6), j = parseOut(out), why = problem(j, allowed);
  if (why) { // einmal mit Korrekturhinweis wiederholen
    out = await gemini(env, system + `\nKORREKTUR: Deine letzte Ausgabe war ungültig (${why}). Erlaubt: ${allowed.join(' | ')}. Antworte erneut NUR mit gültigem JSON.`, contents, true, 0.6);
    j = parseOut(out); why = problem(j, allowed);
  }
  if (why) { // Notlösung: Zustand auf einen erlaubten setzen, Rohtext als Antwort, nichts veröffentlichen
    j = { ...(j && typeof j === 'object' ? j : {}), state: allowed[0], message: String((j && j.message) || out || '').trim() };
    if (j.state === 'WRAP' && !(String(j.headline || '').trim() && String(j.image_prompt || '').trim())) { j.headline = null; j.image_prompt = null; }
  }
  const state = j.state, reply = String(j.message).trim().slice(0, 700);

  // ---- Gedächtnis ----
  const memo = !priv && j.memory_update ? String(j.memory_update).trim() : '';
  if (memo) { await saveQuote(db, d, memo, dossier.latest_race && dossier.latest_race.race_nr); S.quotes = (S.quotes || 0) + 1; }
  let gossipAbout = null, reveal = false;
  const nb = j.new_beef_hook;
  if (!priv && nb && humansMap[nb.target_driver] && nb.target_driver !== d && String(nb.hook || '').trim()) {
    reveal = Math.random() < INTERVIEW.BEEF_REVEAL;
    const qid = await gossipQuestion(db, d, nb.target_driver, String(nb.hook).trim(), reveal, now);
    await saveBeef(db, nb.target_driver, String(nb.hook).trim(), reveal ? d : null, qid);
    S.newBeef = (S.newBeef || 0) + 1;
    if (qid) gossipAbout = nb.target_driver;
  }

  // ---- Offene Presse-Frage im Interview beantwortet? Dann wie im Fragen-Tab auswerten (Ton, Profil, News, Rivalität) ----
  if (!opener && !priv && cur && cur.qid && S.topicTurns === 1 && raw.length >= 3) {
    try { const q = await db.get(`press/questions/${cur.qid}`); if (q && q.driver === d && q.status === 'offen') await evaluateAnswer(env, db, d, cur.qid, q, raw); } catch (e) { /* nice-to-have */ }
  }

  // ---- Zustand fortschreiben ----
  if (state === 'PRESSURE') S.pressure = (S.pressure || 0) + 1;
  if ((state === 'PIVOT' && !opener) || state === 'WRAP') {
    if (cur) { await markDone(db, d, cur); S.done.push(cur.id); if (cur.kind === 'beef') S.beefUsed = (S.beefUsed || 0) + 1; }
    if (state === 'PIVOT') { S.cur = next ? next.id : S.cur; S.topicTurns = 0; } else S.ended = true;
  }

  // ---- WRAP: Schlagzeile veröffentlichen, wichtigste des Tages fürs Titelblatt vormerken ----
  let publishedTitle = null;
  if (state === 'WRAP' && !S.priv && String(j.headline || '').trim()) {
    const title = String(j.headline).trim().slice(0, 120), prio = prioOf(S, dossier.latest_race);
    const res = await db.post('press/news', { title, text: String(j.summary || reply).slice(0, 700), author: 'Lätti', source: 'interview-wrap', driver: d, prio, ts: now });
    publishedTitle = title;
    try { await queueCover(env, db, ctx, { date: berlinNow().date, newsId: res.name, headline: title, driver: d, team, prio, imagePrompt: String(j.image_prompt || '').slice(0, 400), summary: String(j.summary || reply).slice(0, 400), facts: sceneFacts(d, dossier, teams) }); }
    catch (e) { console.error('Titelblatt vormerken:', e.message || e); }
  }

  // ---- speichern ----
  S.state = state; S.lastTs = now;
  if (raw) await db.post(`press/chats/${d}`, { role: 'user', text: raw, ts: now, sid: S.id });
  await db.post(`press/chats/${d}`, { role: 'model', text: reply, ts: now + 1, sid: S.id, state });
  await db.put(`press/session/${d}`, S);

  // Alle 4 Chat-Nachrichten fließt der Charakter-Eindruck ins Profil ein (wie bisher)
  if (raw) {
    const n = ((await db.get(`press/chatCount/${d}`)) || 0) + 1;
    await db.put(`press/chatCount/${d}`, n);
    if (n % 4 === 0) {
      try {
        const last = Object.values((await db.get(`press/chats/${d}`, CHAT_Q)) || {}).filter(m => m.role === 'user').map(m => m.text).slice(-4);
        const a = await analyze(env,
          `Bewerte den Charakter dieses Rennfahrers anhand seiner Äußerungen gegenüber einer Reporterin. ${SCORE_HELP} Antworte NUR mit JSON: ` +
          `{${SCORE_SCHEMA},"summary":"max 12 Wörter","traits":["max 3 Stichworte"],"steckbrief":"ein Satz (max. 20 Wörter) über seine Art, im Stil einer Reporterin"}`,
          last.join('\n---\n'));
        await updateProfile(db, d, a, `Chat: ${a.summary}`);
      } catch (e) { /* Profil-Update ist nice-to-have */ }
    }
  }
  return { reply, state, turn: S.turn, ended: !!S.ended, news: publishedTitle, gossip: gossipAbout, reveal };
}
