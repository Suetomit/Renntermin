// =====================================================================================
// routes/cards.js - Sammelkarten: /buy (Pack kaufen) und /melt (Duplikate einschmelzen)
// =====================================================================================
// Aufgerufen vom Garten-Modul (Tab "Karten"). Karten-Definitionen liegen in press/cardDefs,
// das Inventar jedes Fahrers in press/garden/<Fahrer>/inv. Gezogen wird nur hier im Worker.
// Regeln und Seeds: cards/core.js und cards/v3.js.
import { COUNTRY } from '../config.js';
import { arr, hashStr } from '../lib/util.js';
import { CARD_VERSION, PACKS, makeInforms } from '../cards/core.js';
import * as CARDS_V3 from '../cards/v3.js';
// ---------- Sammelkarten: Definitionen, Pool, Packs kaufen, Duplikate einschmelzen ----------
// Karten der alten Version (3 Stufen pro Fahrer) werden zurückgesetzt, die dafür ausgegebenen Punkte erstattet
export function migrateCards(g) {
  if (g.cardVer === CARD_VERSION) return g;
  if (g.spent) g.points = (g.points || 0) + g.spent;
  delete g.inv; delete g.last; g.spent = 0; g.cardVer = CARD_VERSION;
  return g;
}

// Stellt sicher, dass press/cardDefs stimmt: Basiskarten je Saison (einmal erstellt, danach fest), Inform-Karten aus den Rennergebnissen. Liefert den Ziehungs-Pool.
export async function ensureCards(db) {
  const [RR, rosterRaw, calRaw, seasonRaw, defs0] = await Promise.all([db.get('raceResults'), db.get('driverRoster'), db.get('raceCalendarCodes'), db.get('currentSeason'), db.get('press/cardDefs')]);
  const roster = arr(rosterRaw).filter(d => d.name), cal = arr(calRaw), codes = cal.length ? cal : Object.keys(COUNTRY), season = seasonRaw || 1;
  const fresh = !defs0 || defs0.version !== CARD_VERSION;
  const defs = fresh ? { version: CARD_VERSION, cards: {}, specials: {} } : defs0;
  defs.cards = defs.cards || {}; defs.specials = defs.specials || {};
  let dirty = fresh;
  for (let n = 1; n <= season; n++) { // fehlende Saisons nachbauen (Saison 1 aus den Seeds, ab Saison 2 aus den Ergebnissen der Vorsaison)
    if (Object.values(defs.cards).some(c => c.season === n)) continue;
    Object.assign(defs.cards, n === 1 ? CARDS_V3.buildBaseV3(roster) : CARDS_V3.buildNextBaseV3(n, defs.cards, (await db.get(`seasons/${n - 1}/raceResults`)) || {}, roster));
    dirty = true;
  }
  for (const [k, c] of Object.entries(CARDS_V3.buildCardOnly(roster, season))) if (!defs.cards[k]) { defs.cards[k] = c; dirty = true; } // neue Karten-only-Fahrer
  const sig = String(hashStr(JSON.stringify([RR || {}, roster.map(d => [d.name, d.human || null, d.inPointsGrid === false]), codes, season, CARD_VERSION, CARDS_V3.configV3()])));
  if (dirty || defs.sig !== sig) {
    defs.specials = makeInforms(RR || {}, defs.cards, roster, season, n => COUNTRY[codes[n - 1]] || `Rennen ${n}`, defs.specials);
    Object.assign(defs, { sig, season, updatedAt: Date.now(), config: CARDS_V3.configV3() });
    await db.put('press/cardDefs', defs);
  }
  const maxRace = Math.max(0, ...Object.keys(RR || {}).map(Number).filter(n => RR[n] && Object.keys(RR[n]).length));
  return { defs, pool: CARDS_V3.buildPoolV3(defs, season, maxRace) };
}

export async function buy(env, db, d, b) {
  if (b.prepare) { await ensureCards(db); return { ready: true }; } // nur den Shop vorbereiten
  const pk = String(b.pack || ''), P = PACKS[pk];
  if (!P) throw new Error('Unbekanntes Pack.');
  const { pool } = await ensureCards(db);
  if (pk === 'spezial' && !pool.specials.length) throw new Error('Das Spezial-Pack gibt es, sobald nach einem Rennen Spezialkarten entstanden sind.');
  return db.mutate(`press/garden/${d}`, g => {
    g = migrateCards(g || { points: 0, total: 0, streak: 0 });
    if ((g.points || 0) < P.price) throw new Error(`Dir fehlen noch ${P.price - (g.points || 0)} Gurkenpunkte für dieses Pack.`);
    const keys = CARDS_V3.rollPackV3(pk, pool);
    g.inv = g.inv || {};
    const isNew = keys.map(k => { const fresh = !g.inv[k]; g.inv[k] = (g.inv[k] || 0) + 1; return fresh; });
    g.points -= P.price; g.spent = (g.spent || 0) + P.price;
    g.last = { pack: pk, keys, isNew, ts: Date.now() };
    return { next: g, out: { keys, isNew, points: g.points, pack: pk } };
  });
}

export async function melt(env, db, d, b) {
  const key = String(b.key || '');
  const okKey = /^(driver|team|track|principal):S\d+:[A-Za-z0-9_-]+$/.test(key) || /^icon:[a-z]+:(baby|normal|prime)$/.test(key) || /^special:s\d+-r\d+-[A-Za-z0-9_-]+$/.test(key);
  if (!okKey) throw new Error('Unbekannte Karte.');
  let tier = 'X';
  if (!key.startsWith('special:')) { const c = await db.get(`press/cardDefs/cards/${key}`); tier = c && c.rarity; }
  if (!CARDS_V3.configV3().quicksell[tier]) throw new Error('Unbekannte Karte.');
  return db.mutate(`press/garden/${d}`, g => {
    g = migrateCards(g || {});
    const have = (g.inv && g.inv[key]) || 0, n = b.all ? have - 1 : Math.min(Math.max(1, parseInt(b.n, 10) || 1), have - 1);
    if (have < 2 || n < 1) throw new Error('Von dieser Karte hast du kein Duplikat.');
    g.inv[key] = have - n;
    const gain = n * CARDS_V3.configV3().quicksell[tier]; g.points = (g.points || 0) + gain;
    return { next: g, out: { gain, left: g.inv[key], points: g.points } };
  });
}
