// =====================================================================================
// routes/garden.js - Gurkengarten: /claim (täglich gießen) + Lätti-Tagesklatsch
// =====================================================================================
// Aufgerufen vom Garten-Modul der Website (garden-module.js).
// Wer zweimal täglich gießt, sammelt "Gurkenpunkte" (Serie = Wachstumsstufe der Gurke).
// Firebase-Pfade (nur der Worker schreibt):
//   press/garden/<Fahrer>        Punkte, Serie, Karten-Inventar, Quiz-Stand, Auszahlungs-Marker
//   press/daily/<Datum>/gossip   Tagesklatsch (wird beim ersten Gießen des Tages erzeugt)
// Beim ersten Claim eines Tages legt der Worker nebenbei auch das Karten-Angebot und das Tagesquiz an.
import { PERSONA } from '../config.js';
import { analyze } from '../lib/gemini.js';
import { berlinNow } from '../lib/time.js';
import { hashStr, seededShuffle } from '../lib/util.js';
import { context } from './press.js';
import { ensureQuiz } from './quiz.js';
import { ensureCards, migrateCards } from './cards.js';

// ---------- Gurkengarten (Phase 1): täglicher Claim, Streckenrätsel, Lätti-Tagesklatsch ----------
// Alles liegt unter press/: press/garden/<Fahrer> (Punkte, Serie, Rätselstand) und press/daily/<Datum>/gossip.
const STAGE_FROM = [0, 2, 4, 7, 14]; // ab wie vielen Serientagen welche Wachstumsstufe erreicht ist
const stageOf = s => STAGE_FROM.filter(t => s >= t).length - 1;
const payFor = (stage, slot) => (slot === 'am' ? 20 + 10 * stage : 10 + 5 * stage); // morgens bis 16 Uhr 20-60, abends ab 16 Uhr 10-30
const dayDiff = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 864e5);
const nextStreak = (g, date) => {
  if (!g.lastDay) return 1;
  const gap = dayDiff(date, g.lastDay), s = g.streak || 0;
  return gap === 1 ? s + 1 : gap > 1 ? (s >> Math.min(gap - 1, 10)) + 1 : s; // jeder verpasste Tag halbiert die Serie
};

const GOSSIP_ANGLES = [
  'eine freche Prognose fürs nächste Rennen',
  'ein Gerücht über ein Duell oder eine Rivalität (nur aus den Rivalitäts-Meldungen des Kontexts)',
  'ein erfundener Funkspruch-Gag (beginne mit "Angeblich im Funk:")',
  'Mechaniker-Tratsch über Setups oder Reifen',
  'ein Spitzname für einen Fahrer, passend zu seinem letzten Ergebnis',
  'eine augenzwinkernde Stichelei für den Letzten des letzten Rennens',
  'eine Wette, die im Fahrerlager angeblich läuft (nur Spaß, ohne Einsatz)',
];
// Erzeugt den Tagesklatsch einmal pro Tag (beim ersten Claim). Drei verschiedene Blickwinkel, damit es keine Wiederholung der Presse-News wird.
async function ensureGossip(env, db, date) {
  if (await db.get(`press/daily/${date}/gossip`)) return;
  const ctx = await context(db, null);
  const angles = seededShuffle(GOSSIP_ANGLES, hashStr(date) + 3).slice(0, 3);
  const out = await analyze(env,
    `${PERSONA}\nSchreibe den "Tagesklatsch" für die Startseite: genau 3 kurze Fahrerlager-Häppchen (je max. 25 Wörter, jedes beginnt mit einem passenden Emoji). ` +
    `Häppchen 1: ${angles[0]}. Häppchen 2: ${angles[1]}. Häppchen 3: ${angles[2]}. ` +
    'WICHTIG: Der Klatsch ist KEINE Nachrichtenmeldung. Wiederhole keine der Presse-News oder Rivalitäts-Meldungen aus dem Kontext, sondern denk dir etwas Neues dazu, mit Spott und Übertreibung. ' +
    'Fakten (Platzierungen, Punkte) nur aus dem Kontext, nichts davon erfinden; Gags und Prognosen müssen als Spaß erkennbar sein. Nichts Privates, nichts zu Gesundheit, keine ernsten Beleidigungen. ' +
    'Antworte NUR mit JSON: {"items":["...","...","..."]}', ctx);
  const items = (Array.isArray(out.items) ? out.items : []).map(x => String(x).slice(0, 220)).filter(Boolean).slice(0, 3);
  if (items.length && !(await db.get(`press/daily/${date}/gossip`))) await db.put(`press/daily/${date}/gossip`, { items, ts: Date.now() });
}

export async function claim(env, db, d) {
  const { date, hour } = berlinNow(), slot = hour < 16 ? 'am' : 'pm';
  const res = await db.mutate(`press/garden/${d}`, g => {
    g = migrateCards(g || { points: 0, total: 0, streak: 0 });
    if (g.today && g.today.date === date && g.today[slot]) {
      throw new Error(slot === 'am' ? 'Die Morgenrunde ist schon gegossen. Ab 16 Uhr geht die Abendrunde.' : 'Heute ist alles gegossen. Bis morgen!');
    }
    const first = !g.today || g.today.date !== date;
    const streak = first ? nextStreak(g, date) : g.streak;
    const stage = stageOf(streak), gain = payFor(stage, slot);
    g.streak = streak; g.best = Math.max(g.best || 0, streak);
    if (first) g.lastDay = date;
    g.points = (g.points || 0) + gain; g.total = (g.total || 0) + gain;
    g.today = first ? { date, [slot]: true } : { ...g.today, [slot]: true };
    return { next: g, out: { gain, points: g.points, streak, stage, slot, first } };
  });
  // Nebenarbeiten des Tages, der Claim ist schon gespeichert
  try { await ensureCards(db); } catch (e) { /* wird sonst beim Kaufen angelegt */ }
  try { await ensureQuiz(env, db, date); } catch (e) { /* wird sonst beim Öffnen des Quiz angelegt */ }
  try { await ensureGossip(env, db, date); } catch (e) { /* Klatsch ist nice-to-have */ }
  return res;
}
