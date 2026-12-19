// =====================================================================================
// lib/casino-core.js - Casino: reine Spielregeln (Roulette, Blackjack, Zufall)
// =====================================================================================
// Keine Datenbank, kein Netzwerk - nur Rechnen. Der Zufall kommt IMMER aus crypto im Worker.
// Auch das Lotto nutzt rngInt() von hier. Die Routen /roulette und /blackjack stehen in routes/casino.js.

// Gurkensöhne Cup - Casino-Kern (reine Funktionen, keine Datenbank, kein Netzwerk).
// Zufall kommt IMMER aus crypto im Worker, nie aus dem Browser.

const CASINO = {
  minBet: 5,
  maxBetRoulette: 100,     // Gesamteinsatz pro Dreh
  maxBetBlackjack: 100,    // Einsatz pro Hand (Double verdoppelt, Limit gilt für den Grundeinsatz)
  maxBetsPerSpin: 8,
  dailyLossLimit: 300,     // Netto-Verlust pro Tag, danach ist das Casino bis morgen zu
  dailyPlays: 80,          // Dreh/Hände pro Tag
  bjHandMinutes: 30,       // offene Hand wird danach automatisch gehalten
};

// ---------------------------------------------------------------- Zufall
const u32 = () => crypto.getRandomValues(new Uint32Array(1))[0];
// Gleichverteilte Zahl 0..n-1 ohne Modulo-Verzerrung (Rejection Sampling)
function rngInt(n, src = u32) {
  const lim = Math.floor(2 ** 32 / n) * n;
  let x; do { x = src(); } while (x >= lim);
  return x % n;
}

// ---------------------------------------------------------------- Roulette (europäisch, eine Null, 37 Felder)
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const colorOf = n => (n === 0 ? 'green' : RED.has(n) ? 'red' : 'black');
const spin = src => rngInt(37, src);

// Wette: { t: 'num'|'red'|'black'|'even'|'odd'|'low'|'high'|'dozen'|'col', v?: Zahl, a: Einsatz }
const NEEDS_V = { num: [0, 36], dozen: [1, 3], col: [1, 3] };
const SIMPLE = ['red', 'black', 'even', 'odd', 'low', 'high'];
function validateBets(raw) {
  if (!Array.isArray(raw) || !raw.length) throw new Error('Keine Wette gesetzt.');
  if (raw.length > CASINO.maxBetsPerSpin) throw new Error(`Maximal ${CASINO.maxBetsPerSpin} Wetten pro Dreh.`);
  const seen = new Set(), bets = [];
  for (const b of raw) {
    const t = String(b && b.t), a = b && b.a;
    if (!Number.isInteger(a) || a < 1) throw new Error('Ungültiger Einsatz.');
    let v = null;
    if (NEEDS_V[t]) { v = b.v; if (!Number.isInteger(v) || v < NEEDS_V[t][0] || v > NEEDS_V[t][1]) throw new Error('Ungültige Wette.'); }
    else if (!SIMPLE.includes(t)) throw new Error('Unbekannte Wettart.');
    const k = t + ':' + v; if (seen.has(k)) throw new Error('Gleiche Wette doppelt, bitte zusammenfassen.');
    seen.add(k); bets.push({ t, v, a });
  }
  const stake = bets.reduce((s, b) => s + b.a, 0);
  if (stake < CASINO.minBet) throw new Error(`Mindesteinsatz: ${CASINO.minBet} Punkte.`);
  if (stake > CASINO.maxBetRoulette) throw new Error(`Maximaler Gesamteinsatz pro Dreh: ${CASINO.maxBetRoulette} Punkte.`);
  return { bets, stake };
}
// Faktor auf den Einsatz, inklusive Einsatz (0 = verloren)
function multiplier(b, n) {
  switch (b.t) {
    case 'num': return n === b.v ? 36 : 0;
    case 'red': return n > 0 && RED.has(n) ? 2 : 0;
    case 'black': return n > 0 && !RED.has(n) ? 2 : 0;
    case 'even': return n > 0 && n % 2 === 0 ? 2 : 0;
    case 'odd': return n % 2 === 1 ? 2 : 0;
    case 'low': return n >= 1 && n <= 18 ? 2 : 0;
    case 'high': return n >= 19 ? 2 : 0;
    case 'dozen': return n > 0 && Math.ceil(n / 12) === b.v ? 3 : 0;
    case 'col': return n > 0 && ((n - 1) % 3) + 1 === b.v ? 3 : 0;
    default: return 0;
  }
}
function settleRoulette(bets, n) {
  const lines = bets.map(b => ({ ...b, win: b.a * multiplier(b, n) }));
  return { n, color: colorOf(n), stake: bets.reduce((s, b) => s + b.a, 0), payout: lines.reduce((s, l) => s + l.win, 0), lines };
}

// ---------------------------------------------------------------- Blackjack (6 Decks, Dealer steht bei jeder 17, kein Split/Insurance)
// Karte = 0..51, Rang = c % 13 (0 = Ass, 9 = Zehn, 10 = Bube, 11 = Dame, 12 = König), Farbe = floor(c / 52 * 4)
const rankOf = c => c % 13;
const suitOf = c => Math.floor((c % 52) / 13);
function handValue(cards) {
  let t = 0, aces = 0;
  for (const c of cards) { const r = rankOf(c); t += r === 0 ? 11 : r >= 9 ? 10 : r + 1; if (r === 0) aces++; }
  while (t > 21 && aces) { t -= 10; aces--; }
  return { total: t, soft: aces > 0 };
}
const isBlackjack = cards => cards.length === 2 && handValue(cards).total === 21;

// Die ersten n Karten eines frisch gemischten 6-Deck-Schuhs (Ziehen ohne Zurücklegen, jede Hand neuer Schuh)
function freshDeck(n = 40, src) {
  const shoe = Array.from({ length: 312 }, (_, i) => i % 52);
  for (let i = 0; i < n; i++) { const j = i + rngInt(312 - i, src); [shoe[i], shoe[j]] = [shoe[j], shoe[i]]; }
  return shoe.slice(0, n);
}

function deal(bet, src) {
  const d = freshDeck(40, src);
  return { deck: d, i: 4, player: [d[0], d[2]], dealer: [d[1], d[3]], bet, doubled: false };
}
const draw = s => { if (s.i >= s.deck.length) throw new Error('Kartenstapel leer.'); return s.deck[s.i++]; };
const stake = s => s.bet * (s.doubled ? 2 : 1);
const naturalOver = s => isBlackjack(s.player) || isBlackjack(s.dealer); // Dealer schaut bei Ass/Zehn nach, beide Naturals enden sofort

function hit(s) { const n = { ...s, player: [...s.player] }; n.player.push(draw(n)); return n; }
function dealerPlay(s) {
  const n = { ...s, dealer: [...s.dealer] };
  while (handValue(n.dealer).total < 17) n.dealer.push(draw(n));
  return n;
}
function double(s) {
  if (s.player.length !== 2 || s.doubled) throw new Error('Verdoppeln geht nur mit den ersten zwei Karten.');
  const n = hit({ ...s, doubled: true });
  return n;
}
// Ergebnis einer fertigen Hand. payout = gesamte Auszahlung inklusive Einsatz.
function result(s) {
  const p = handValue(s.player).total, d = handValue(s.dealer).total, st = stake(s);
  if (isBlackjack(s.player) && !isBlackjack(s.dealer)) return { outcome: 'blackjack', payout: Math.floor(s.bet * 2.5) }; // Einsatz + 3:2 (abgerundet)
  if (isBlackjack(s.dealer) && !isBlackjack(s.player)) return { outcome: 'lose', payout: 0 };
  if (isBlackjack(s.dealer) && isBlackjack(s.player)) return { outcome: 'push', payout: st };
  if (p > 21) return { outcome: 'lose', payout: 0 };
  if (d > 21 || p > d) return { outcome: 'win', payout: st * 2 };
  if (p === d) return { outcome: 'push', payout: st };
  return { outcome: 'lose', payout: 0 };
}
// Öffentliche Sicht (ohne Hole Card, solange die Hand läuft)
function view(s, reveal) {
  return { player: s.player, playerTotal: handValue(s.player).total, dealer: reveal ? s.dealer : [s.dealer[0]], dealerTotal: reveal ? handValue(s.dealer).total : null,
    bet: stake(s), doubled: s.doubled, canDouble: !reveal && s.player.length === 2 && !s.doubled, open: !reveal };
}


export { CASINO, u32, rngInt, RED, colorOf, spin, validateBets, multiplier, settleRoulette, rankOf, suitOf, handValue, isBlackjack, freshDeck, deal, stake, naturalOver, hit, dealerPlay, double, result, view };
