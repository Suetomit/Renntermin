// =====================================================================================
// routes/casino.js - Casino im Gurkengarten: /roulette und /blackjack
// =====================================================================================
// Aufgerufen von casino-ui.mjs (Tab "Casino"). Spielgeld = Gurkenpunkte.
// Firebase-Pfade (nur der Worker schreibt):
//   press/garden/<Fahrer>/points   Kontostand (gemeinsam mit Gießen, Quiz, Packs, Lotto)
//   press/casino/<Fahrer>/day      Tageslimit (Verlust und Anzahl Runden)
//   press/casino/<Fahrer>/bj       laufende Blackjack-Hand (Kartenstapel verschlüsselt, siehe Secret CASINO_KEY)
// Secret: CASINO_KEY (Base64 von 32 Zufallsbytes). Ohne ihn läuft das Casino nicht.
import * as CASINO_CORE from '../lib/casino-core.js';
import { dbToken } from '../lib/firebase.js';
const C = CASINO_CORE;
// Gurkensöhne Cup - Casino-Routen für den Cloudflare-Worker (press-worker.js).
// Einbinden: import { casinoRoutes } from './casino-worker.mjs'; const ROUTES = { ..., ...casinoRoutes };
// Neues Secret: CASINO_KEY (32 Zufallsbytes als Base64, z.B. `openssl rand -base64 32`). Ohne Key läuft das Casino nicht.
// Datenpfade (alle unter press/, dort darf der Worker schreiben):
//   press/garden/<Fahrer>/points        Kontostand (gemeinsam mit Gießen, Quiz, Packs)
//   press/casino/<Fahrer>/day           { date, net, plays }  Tageslimit
//   press/casino/<Fahrer>/bj            { v, enc, view, paid, ts }  Blackjack-Hand; enc = verschlüsselter Zustand (Schuh, Hole Card)


class Abort extends Error {}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
// Der Worker meldet sich bei Firebase per Service-Account an (dbToken aus lib/firebase.js), falls das Secret gesetzt ist.
const url = async (env, p) => { const t = await dbToken(env); return `${env.FIREBASE_DB_URL}/${p}.json${t ? '?access_token=' + encodeURIComponent(t) : ''}`; };

// ---------------------------------------------------------------- Firebase mit ETag (optimistische Sperre)
async function load(env, path) {
  const r = await fetch(await url(env, path), { headers: { 'X-Firebase-ETag': 'true' } });
  if (!r.ok) throw new Error(`Firebase GET ${path}: ${r.status}`);
  return { etag: r.headers.get('ETag'), val: await r.json() };
}
async function save(env, path, etag, value) {
  const r = await fetch(await url(env, path), { method: 'PUT', headers: etag ? { 'if-match': etag } : {}, body: JSON.stringify(value) });
  if (r.status === 412) return false;
  if (!r.ok) throw new Error(`Firebase PUT ${path}: ${r.status}`);
  return true;
}
// fn(cur) -> neuer Wert (oder wirft Abort). Wiederholt bei parallelen Änderungen.
async function txn(env, path, fn) {
  for (let i = 0; i < 8; i++) {
    const { etag, val } = await load(env, path), next = fn(val);
    if (await save(env, path, etag, next)) return next;
    await sleep(25 * (i + 1));
  }
  throw new Error('Gerade zu viel los, bitte nochmal versuchen.');
}
const points = async (env, d) => { const p = (await load(env, `press/garden/${d}/points`)).val; return Number.isFinite(p) ? p : 0; };
// delta auf den Kontostand. strict: ohne Deckung abbrechen, sonst bei 0 abschneiden (nur für Auszahlungen nach fertigem Spielzustand)
const pay = (env, d, delta, strict) => txn(env, `press/garden/${d}/points`, cur => {
  const p = Number.isFinite(cur) ? cur : 0;
  if (strict && p + delta < 0) throw new Abort('Nicht genug Gurkenpunkte.');
  return Math.max(0, p + delta);
});
const freshDay = v => (v && v.date === today() ? v : { date: today(), net: 0, plays: 0 });
const getDay = async (env, d) => freshDay((await load(env, `press/casino/${d}/day`)).val);
const dayAdd = (env, d, net, plays) => txn(env, `press/casino/${d}/day`, cur => { const x = freshDay(cur); return { ...x, net: x.net + net, plays: x.plays + plays }; });
const allowance = day => Math.max(0, C.CASINO.dailyLossLimit + Math.min(day.net, 0));

async function guard(env, d, stake) {
  const day = await getDay(env, d), left = allowance(day);
  if (day.plays >= C.CASINO.dailyPlays) throw new Abort(`Tageslimit erreicht (${C.CASINO.dailyPlays} Runden). Morgen geht es weiter.`);
  if (left <= 0) throw new Abort(`Verlustlimit für heute erreicht (${C.CASINO.dailyLossLimit} Punkte). Morgen geht es weiter.`);
  if (stake > left) throw new Abort(`Heute sind nur noch ${left} Punkte Einsatz möglich (Verlustlimit).`);
  if ((await points(env, d)) < stake) throw new Abort('Nicht genug Gurkenpunkte.');
  return day;
}

// ---------------------------------------------------------------- Verschlüsselung des Blackjack-Zustands
// Die Datenbank ist lesbar. Schuh und Hole Card liegen deshalb nur verschlüsselt (AES-GCM) darin, öffentlich ist nur "view".
async function aesKey(env) {
  if (!env.CASINO_KEY) throw new Abort('Casino ist noch nicht eingerichtet (CASINO_KEY fehlt im Worker).');
  return crypto.subtle.importKey('raw', Uint8Array.from(atob(env.CASINO_KEY), c => c.charCodeAt(0)), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function seal(env, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(env), new TextEncoder().encode(JSON.stringify(obj))));
  const o = new Uint8Array(12 + ct.length); o.set(iv); o.set(ct, 12);
  return btoa(String.fromCharCode(...o));
}
async function unseal(env, s) {
  const b = Uint8Array.from(atob(s), c => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, await aesKey(env), b.slice(12))));
}

// ---------------------------------------------------------------- Roulette
async function roulette(env, db, d, b) {
  const { bets, stake } = C.validateBets(b.bets);
  await guard(env, d, stake);
  const r = C.settleRoulette(bets, C.spin());        // Ergebnis steht VOR der Buchung fest, die Buchung ist atomar
  const pts = await pay(env, d, r.payout - stake, true);
  const day = await dayAdd(env, d, r.payout - stake, 1);
  return { ...r, net: r.payout - stake, points: pts, allowance: allowance(day), playsLeft: C.CASINO.dailyPlays - day.plays };
}

// ---------------------------------------------------------------- Blackjack
const bjPath = d => `press/casino/${d}/bj`;
async function bjFinish(env, d, s, expectV, extra = 0) {
  const { etag, val } = await load(env, bjPath(d));
  if (!val || val.v !== expectV || !val.enc) throw new Abort('Die Hand wurde parallel geändert, bitte nochmal.');
  const res = C.result(s), v = C.view(s, true);
  v.outcome = res.outcome; v.payout = res.payout;
  if (!(await save(env, bjPath(d), etag, { v: expectV + 1, enc: null, view: v, paid: true, ts: Date.now() }))) throw new Abort('Parallele Aktion erkannt, bitte nochmal.');
  const delta = res.payout - extra;                  // Grundeinsatz wurde beim Austeilen schon abgebucht, extra = Double-Einsatz
  const pts = delta ? await pay(env, d, delta, false) : await points(env, d);
  const day = await dayAdd(env, d, delta, 0);
  return { view: v, outcome: res.outcome, payout: res.payout, points: pts, allowance: allowance(day) };
}
async function blackjack(env, db, d, b) {
  const act = String(b.action || '');
  if (!['deal', 'hit', 'stand', 'double'].includes(act)) throw new Abort('Unbekannte Aktion.');
  let { etag, val: node } = await load(env, bjPath(d));
  let s = node && node.enc ? await unseal(env, node.enc) : null;

  if (s && Date.now() > s.exp) {                      // abgelaufene Hand: automatisch halten
    await bjFinish(env, d, C.dealerPlay(s), node.v);
    if (act !== 'deal') throw new Abort('Die Hand war abgelaufen und wurde automatisch gehalten.');
    ({ etag, val: node } = await load(env, bjPath(d))); s = null;
  }

  if (act === 'deal') {
    if (s) throw new Abort('Du hast noch eine offene Hand.');
    const bet = b.bet;
    if (!Number.isInteger(bet) || bet < C.CASINO.minBet || bet > C.CASINO.maxBetBlackjack) throw new Abort(`Einsatz: ${C.CASINO.minBet} bis ${C.CASINO.maxBetBlackjack} Punkte.`);
    await guard(env, d, bet);
    const st = { ...C.deal(bet), exp: Date.now() + C.CASINO.bjHandMinutes * 60000 }, v = (node && node.v || 0) + 1;
    // Erst die Hand sichern (nur ein paralleler Request gewinnt), dann den Einsatz abbuchen
    if (!(await save(env, bjPath(d), etag, { v, enc: await seal(env, st), view: C.view(st, false), paid: false, ts: Date.now() }))) throw new Abort('Parallele Aktion erkannt, bitte nochmal.');
    try { await pay(env, d, -bet, true); }
    catch (e) { await save(env, bjPath(d), null, { v: v + 1, enc: null, view: null, paid: true, ts: Date.now() }); throw e; }
    await dayAdd(env, d, -bet, 1);
    if (C.naturalOver(st)) return bjFinish(env, d, st, v);
    return { view: C.view(st, false), points: await points(env, d), allowance: allowance(await getDay(env, d)) };
  }

  if (!s) throw new Abort('Keine offene Hand. Teile zuerst aus.');
  if (act === 'hit') {
    const n = C.hit(s);
    if (C.handValue(n.player).total > 21) return bjFinish(env, d, n, node.v);
    if (!(await save(env, bjPath(d), etag, { v: node.v + 1, enc: await seal(env, n), view: C.view(n, false), paid: false, ts: Date.now() }))) throw new Abort('Parallele Aktion erkannt, bitte nochmal.');
    return { view: C.view(n, false), points: await points(env, d) };
  }
  if (act === 'stand') return bjFinish(env, d, C.dealerPlay(s), node.v);
  // double
  if (s.player.length !== 2 || s.doubled) throw new Abort('Verdoppeln geht nur mit den ersten zwei Karten.');
  const day = await getDay(env, d);
  if (s.bet > allowance(day)) throw new Abort('Dafür reicht das Verlustlimit heute nicht mehr.');
  if ((await points(env, d)) < s.bet) throw new Abort('Nicht genug Gurkenpunkte zum Verdoppeln.');
  let n = C.double(s);
  if (C.handValue(n.player).total <= 21) n = C.dealerPlay(n);
  return bjFinish(env, d, n, node.v, s.bet);
}

const casinoRoutes = { roulette, blackjack };
// Für LIMITS im Worker (Tageszähler je Route, Blackjack zählt jede Aktion)
const casinoLimits = { roulette: 120, blackjack: 400 };


export { casinoRoutes, casinoLimits };
