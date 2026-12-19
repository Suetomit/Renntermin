// =====================================================================================
// routes/lotto.js - Gurken-Lotto: Ziehung Mittwoch und Sonntag, gemeinsamer Jackpot
// =====================================================================================
// Aufgerufen von lotto-ui.mjs (Tab "Lotto") per /lotto (Aktionen: status, draw, buy).
// Zusätzlich ruft Cloudflare per Cron (siehe wrangler.jsonc) cron() auf, damit die Ziehung
// auch dann stattfindet, wenn niemand die Seite offen hat.
// Datenpfade (alle unter press/lotto, nur der Worker schreibt):
//   current                        { id, closeAt, drawAt }   älteste noch nicht gezogene Runde (id = Datum des Ziehungstags Mi/So, Europe/Berlin). Gekauft werden kann immer für diese und die darauffolgende Ziehung.
//   jackpot                        { carry, round }          Übertrag nach der zuletzt abgerechneten Runde
//   rounds/<id>/tickets/<Fahrer>   { enc, count }            enc = AES-GCM-verschlüsselte Scheinliste, count = öffentliche Anzahl bezahlter Scheine
//   history/<id>                   Ziehungsergebnis inkl. aller Scheine (erst NACH der Ziehung öffentlich), Auszahlungen, Jackpot-Rest
//   press/garden/<Fahrer>/lottoPaid/<id>   Marker "diese Runde wurde ausgezahlt" (macht die Auszahlung idempotent)
// Neues Secret (optional): LOTTO_KEY (32 Zufallsbytes Base64). Ohne LOTTO_KEY wird CASINO_KEY benutzt.
import { PERSONA } from '../config.js';
import { analyze } from '../lib/gemini.js';
import * as CASINO_CORE from '../lib/casino-core.js';
const CFG = {
  ver: 2,                           // Regelversion (3 aus 10), löst die einmalige Scheine-Migration aus
  pool: 10, picks: 3, szMax: 5,
  price: 25, maxTickets: 3,
  potPerTicket: 17,                 // Anteil des Einsatzes, der in den Jackpot fließt (17 von 25 = 68 %)
  startPot: 300,                    // Mindest-Sockel nach einem Jackpot-Treffer (vom System gestiftet)
  jackpotTiers: ['T3S'],            // ['T3', 'T3S'] = jeder Dreier teilt den Jackpot (viel häufiger)
  prizes: { T2: 10, T2S: 50, T3: 150 }, // feste Gewinne (T3S = Jackpot)
  closeHM: [17, 55], drawHM: [19, 0],
  staleSec: 120,                    // unbezahlte Reservierungen verfallen nach 2 Minuten
  keepHistory: 12,
};

// ---------------------------------------------------------------- Zeit (Europe/Berlin, DST-sicher)
const TZ = 'Europe/Berlin';
const FMT = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const berlinAsUtc = ts => { const p = Object.fromEntries(FMT.formatToParts(new Date(ts)).map(x => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second); };
const offsetAt = ts => berlinAsUtc(ts) - (ts - (ts % 1000));
const atBerlin = (ds, h, m) => { const [y, mo, d] = ds.split('-').map(Number), naive = Date.UTC(y, mo - 1, d, h, m, 0); let t = naive - offsetAt(naive); t = naive - offsetAt(t); return t; };
const berlinDate = ts => new Date(ts).toLocaleDateString('sv-SE', { timeZone: TZ });
const addDays = (ds, n) => new Date(Date.parse(ds + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const DRAW_DOW = [3, 0]; // Ziehungstage: Mittwoch, Sonntag
const dowOf = ds => new Date(ds + 'T12:00:00Z').getUTCDay();
const drawOnOrAfter = ds => { while (!DRAW_DOW.includes(dowOf(ds))) ds = addDays(ds, 1); return ds; };
const nextDrawAfter = id => drawOnOrAfter(addDays(id, 1));
const dayLabel = id => (dowOf(id) === 3 ? 'Mittwoch' : 'Sonntag');
const roundInfo = id => ({ id, closeAt: atBerlin(id, ...CFG.closeHM), drawAt: atBerlin(id, ...CFG.drawHM) });
// Erster Ziehungstag (Mi/So), dessen Ziehung noch in der Zukunft liegt
const nextRoundId = now => { let id = drawOnOrAfter(berlinDate(now)); if (atBerlin(id, ...CFG.drawHM) <= now) id = nextDrawAfter(id); return id; };

// ---------------------------------------------------------------- Zufall (nur Worker, crypto)
const rngInt = n => CASINO_CORE.rngInt(n);
function pickDistinct(size, k) {
  const a = Array.from({ length: size }, (_, i) => i + 1);
  for (let i = 0; i < k; i++) { const j = i + rngInt(size - i); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, k).sort((x, y) => x - y);
}
const quickPick = () => ({ n: pickDistinct(CFG.pool, CFG.picks), s: rngInt(CFG.szMax) + 1 });
function validatePick(numbers, sz) {
  const n = Array.isArray(numbers) ? numbers.map(Number) : [];
  if (n.length !== CFG.picks || !n.every(x => Number.isInteger(x) && x >= 1 && x <= CFG.pool) || new Set(n).size !== CFG.picks) throw new Error(`Bitte genau ${CFG.picks} verschiedene Zahlen von 1 bis ${CFG.pool} wählen.`);
  const s = Number(sz);
  if (!Number.isInteger(s) || s < 1 || s > CFG.szMax) throw new Error(`Die Superzahl muss zwischen 1 und ${CFG.szMax} liegen.`);
  return { n: n.sort((x, y) => x - y), s };
}
const validNums = t => !!t && Array.isArray(t.n) && t.n.length === CFG.picks && t.n.every(x => Number.isInteger(x) && x >= 1 && x <= CFG.pool) && new Set(t.n).size === CFG.picks;

// ---------------------------------------------------------------- Auswertung (rein, ohne Datenbank)
function evaluate(tickets, nums, sz, pot) {
  const out = tickets.map(t => {
    const hits = t.n.filter(x => nums.includes(x)).length, szHit = t.s === sz;
    const tier = hits === 3 ? (szHit ? 'T3S' : 'T3') : hits === 2 ? (szHit ? 'T2S' : 'T2') : null;
    return { d: t.d, n: t.n, s: t.s, hits, ...(tier ? { tier } : {}), win: 0 };
  });
  const jp = out.filter(t => t.tier && CFG.jackpotTiers.includes(t.tier));
  const share = jp.length ? Math.floor(pot / jp.length) : 0;
  out.forEach(t => { if (t.tier) t.win = jp.includes(t) ? share : CFG.prizes[t.tier]; });
  const payouts = {};
  out.forEach(t => { if (t.win > 0) payouts[t.d] = (payouts[t.d] || 0) + t.win; });
  const jpTotal = share * jp.length;
  return { tickets: out, payouts, jackpotHit: jp.length > 0, jpTotal, jackpotAfter: jp.length ? CFG.startPot + (pot - jpTotal) : pot };
}

// ---------------------------------------------------------------- Verschlüsselung (Tipps anderer bleiben bis zur Ziehung geheim)
async function aesKey(env) {
  const raw = env.LOTTO_KEY || env.CASINO_KEY;
  if (!raw) throw new Error('Lotto ist noch nicht eingerichtet (LOTTO_KEY oder CASINO_KEY fehlt im Worker).');
  return crypto.subtle.importKey('raw', Uint8Array.from(atob(raw), c => c.charCodeAt(0)), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
// AAD bindet den Block an Runde + Fahrer: ein in einen anderen Knoten kopierter Block lässt sich nicht entschlüsseln
async function seal(env, obj, aad) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(aad) }, await aesKey(env), new TextEncoder().encode(JSON.stringify(obj))));
  const o = new Uint8Array(12 + ct.length); o.set(iv); o.set(ct, 12);
  return btoa(String.fromCharCode(...o));
}
async function unseal(env, s, aad) {
  const b = Uint8Array.from(atob(s), c => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12), additionalData: new TextEncoder().encode(aad) }, await aesKey(env), b.slice(12))));
}
const tPath = (id, d) => `press/lotto/rounds/${id}/tickets/${d}`;
const aadOf = (id, d) => `${id}|${d}`;
async function readTickets(env, id, d, node) {
  if (!node || !node.enc) return [];
  try { return await unseal(env, node.enc, aadOf(id, d)); } catch (e) { console.error('Lotto: Scheine nicht lesbar', id, d); return []; }
}
const sealNode = async (env, id, d, list) => ({ enc: await seal(env, list, aadOf(id, d)), count: list.filter(t => t.paid).length });

// ---------------------------------------------------------------- Konto
const pay = (db, d, delta, strict) => db.mutate(`press/garden/${d}/points`, cur => {
  const p = Number.isFinite(cur) ? cur : 0;
  if (strict && p + delta < 0) throw new Error(`Dir fehlen noch ${-(p + delta)} Gurkenpunkte für einen Schein.`);
  const next = Math.max(0, p + delta);
  return { next, out: next };
});

// ---------------------------------------------------------------- Runde
async function getCurrent(db) {
  const c = await db.get('press/lotto/current');
  if (c) return c;
  const fresh = roundInfo(nextRoundId(Date.now()));
  return db.mutate('press/lotto/current', cur => ({ next: cur || fresh, out: cur || fresh }));
}

async function announce(env, db, r) {
  const names = [...new Set(r.tickets.filter(t => t.win > 0 && CFG.jackpotTiers.includes(t.tier)).map(t => t.d))];
  let title = `🎰 Jackpot geknackt: ${names.join(' & ')}`;
  let text = `Volltreffer im Gurken-Lotto: ${r.nums.join(', ')} mit Superzahl ${r.sz}. ${names.join(' und ')} ${names.length > 1 ? 'teilen sich' : 'kassiert'} den Jackpot von ${r.jpTotal} Gurkenpunkten.`;
  try {
    const a = await analyze(env,
      `${PERSONA}\nSchreibe eine kurze Eilmeldung (Text max. 50 Wörter) über den Jackpot im Gurken-Lotto. Nutze NUR diese Fakten, erfinde nichts dazu. Antworte NUR mit JSON: {"title":"max 10 Wörter","text":"..."}`,
      `Gewinner: ${names.join(', ')}. Gewinnzahlen: ${r.nums.join(', ')}, Superzahl ${r.sz}. Jackpot: ${r.jpTotal} Gurkenpunkte.`);
    if (a && a.title && a.text) { title = String(a.title); text = String(a.text); }
  } catch (e) { /* Standardtext bleibt */ }
  await db.post('press/news', { title: title.slice(0, 120), text: text.slice(0, 700), author: 'Lätti', source: 'lotto', ts: Date.now() });
}

// Zieht eine fällige Runde und rechnet sie ab. Jeder Schritt ist idempotent, ein abgebrochener Lauf wird beim nächsten Aufruf fortgesetzt.
async function drawRound(env, db, id) {
  const hp = `press/lotto/history/${id}`;
  // 1) Ziehung festschreiben: genau EIN Request gewinnt (ETag), alle anderen lesen das fertige Ergebnis
  const r = await db.mutate(hp, async cur => {
    if (cur) return { next: cur, out: cur };
    const [nodes, jp] = await Promise.all([db.get(`press/lotto/rounds/${id}/tickets`), db.get('press/lotto/jackpot')]);
    const tickets = [];
    for (const [d, node] of Object.entries(nodes || {})) for (const t of await readTickets(env, id, d, node)) if (t.paid && validNums(t)) tickets.push({ d, n: t.n, s: t.s });
    const carry = jp && Number.isFinite(jp.carry) ? jp.carry : CFG.startPot;
    const pot = carry + tickets.length * CFG.potPerTicket;
    const nums = pickDistinct(CFG.pool, CFG.picks), sz = rngInt(CFG.szMax) + 1;
    const ev = evaluate(tickets, nums, sz, pot);
    const res = { id, ts: Date.now(), nums, sz, count: tickets.length, pot, tickets: ev.tickets, payouts: ev.payouts, jackpotHit: ev.jackpotHit, jpTotal: ev.jpTotal, jackpotAfter: ev.jackpotAfter, settled: false, newsDone: false };
    return { next: res, out: res };
  });
  if (r.settled) return r;

  // 2) Auszahlung je Fahrer, pro Fahrer und Runde nur einmal (Marker im Garten-Knoten)
  for (const [d, amt] of Object.entries(r.payouts || {})) {
    await db.mutate(`press/garden/${d}`, g => {
      g = g || { points: 0, total: 0, streak: 0 };
      if (g.lottoPaid && g.lottoPaid[id] !== undefined) return { next: g, out: false };
      g.points = (g.points || 0) + amt;
      const paid = { ...(g.lottoPaid || {}), [id]: amt };
      Object.keys(paid).sort().slice(0, -10).forEach(k => delete paid[k]);
      g.lottoPaid = paid;
      return { next: g, out: true };
    });
  }
  // 3) Jackpot-Übertrag setzen (nur einmal pro Runde)
  await db.mutate('press/lotto/jackpot', cur => (cur && cur.round === id) ? { next: cur, out: false } : { next: { carry: r.jackpotAfter, round: id }, out: true });
  // 4) Lätti-News, wenn der Jackpot fiel (Recht zum Posten wird per ETag vergeben)
  if (r.jackpotHit) {
    const mine = await db.mutate(`${hp}/newsDone`, cur => cur === true ? { next: true, out: false } : { next: true, out: true });
    if (mine) { try { await announce(env, db, r); } catch (e) { console.error('Lotto-News:', e); } }
  }
  // 5) Zeiger auf die nächste Ziehung (Mi -> So -> Mi ...), verpasste Ziehungen werden von ensureDraw der Reihe nach nachgeholt
  await db.mutate('press/lotto/current', cur => (cur && cur.id !== id) ? { next: cur, out: false } : { next: roundInfo(nextDrawAfter(id)), out: true });
  // 6) abschließen, Scheine der Runde löschen (stehen ja in history), alte Historie kappen
  const was = await db.mutate(`${hp}/settled`, cur => ({ next: true, out: cur === true }));
  if (!was) {
    try {
      await db.put(`press/lotto/rounds/${id}`, null);
      const keys = Object.keys((await db.get('press/lotto/history', '?shallow=true')) || {}).sort();
      for (const k of keys.slice(0, Math.max(0, keys.length - CFG.keepHistory))) await db.put(`press/lotto/history/${k}`, null);
    } catch (e) { /* Aufräumen ist nice-to-have */ }
  }
  return { ...r, settled: true };
}

// Einmalig nach Regeländerung (3 aus 10): Scheine mit ungültigen Zahlen (z. B. > 10) werden erstattet (bezahlt) bzw. verworfen (nur reserviert).
// Idempotent: Erstattungsmarker je Schein im Garten-Knoten; erst erstatten, dann entfernen. Marker rulesVer wird erst nach komplettem Durchlauf gesetzt.
async function migrateTickets(env, db) {
  if ((await db.get('press/lotto/rulesVer')) === CFG.ver) return;
  const rounds = (await db.get('press/lotto/rounds')) || {}, info = {};
  for (const [id, rd] of Object.entries(rounds)) {
    for (const [d, node] of Object.entries((rd && rd.tickets) || {})) {
      const list = await readTickets(env, id, d, node), bad = list.filter(t => !validNums(t));
      if (!bad.length) continue;
      for (const t of bad.filter(x => x.paid)) {
        await db.mutate(`press/garden/${d}`, g => {
          g = g || { points: 0, total: 0, streak: 0 };
          if (g.lottoRefunded && g.lottoRefunded[t.id] !== undefined) return { next: g, out: false };
          g.points = (g.points || 0) + CFG.price;
          const m = { ...(g.lottoRefunded || {}), [t.id]: Date.now() };
          Object.entries(m).sort((a, b) => b[1] - a[1]).slice(40).forEach(([k]) => delete m[k]);
          g.lottoRefunded = m;
          return { next: g, out: true };
        });
        const i = info[d] = info[d] || { n: 0, amount: 0 }; i.n++; i.amount += CFG.price;
      }
      await db.mutate(tPath(id, d), async cur => {
        const keep = (await readTickets(env, id, d, cur)).filter(validNums);
        return { next: keep.length ? await sealNode(env, id, d, keep) : null, out: true };
      });
    }
  }
  for (const [d, i] of Object.entries(info)) {
    await db.mutate(`press/garden/${d}`, g => { g = g || {}; g.lottoRefundInfo = { ...i, ts: Date.now() }; return { next: g, out: true }; });
  }
  await db.put('press/lotto/rulesVer', CFG.ver);
}

async function ensureDraw(env, db) {
  await migrateTickets(env, db);
  for (let i = 0; i < 4; i++) { // fällige Ziehungen der Reihe nach, damit der Jackpot-Übertrag stimmt
    const c = await getCurrent(db);
    if (Date.now() < c.drawAt) return null;
    await drawRound(env, db, c.id);
  }
  return null;
}

// ---------------------------------------------------------------- Status und Schein abgeben
// Gekauft werden kann immer für die nächsten zwei Ziehungen (z. B. Mi + So). Der Jackpot ist gemeinsam, der Übertrag wandert von Ziehung zu Ziehung.
const windowOf = c => [c, roundInfo(nextDrawAfter(c.id))];
async function status(env, db, d) {
  await ensureDraw(env, db);
  const c = await getCurrent(db), now = Date.now(), win = windowOf(c);
  const [jp, hist, points, refundInfo, ...nodes] = await Promise.all([
    db.get('press/lotto/jackpot'), db.get('press/lotto/history', '?orderBy=%22%24key%22&limitToLast=6'), db.get(`press/garden/${d}/points`),
    db.get(`press/garden/${d}/lottoRefundInfo`),
    ...win.map(r => db.get(`press/lotto/rounds/${r.id}/tickets`)),
  ]);
  const rounds = [];
  for (let i = 0; i < win.length; i++) {
    const r = win[i], counts = {}; let total = 0;
    for (const [p, n] of Object.entries(nodes[i] || {})) { counts[p] = n.count || 0; total += n.count || 0; }
    const mine = (await readTickets(env, r.id, d, (nodes[i] || {})[d])).filter(t => t.paid).map(t => ({ n: t.n, s: t.s }));
    rounds.push({ id: r.id, closeAt: r.closeAt, drawAt: r.drawAt, open: now < r.closeAt, tickets: total, counts, mine });
  }
  const carry = jp && Number.isFinite(jp.carry) ? jp.carry : CFG.startPot, f = rounds[0];
  return {
    now, rounds, round: { id: f.id, closeAt: f.closeAt, drawAt: f.drawAt, open: f.open },
    jackpot: carry + f.tickets * CFG.potPerTicket, carry, tickets: f.tickets, counts: f.counts, mine: f.mine, points: Number.isFinite(points) ? points : 0,
    cfg: { pool: CFG.pool, picks: CFG.picks, szMax: CFG.szMax, price: CFG.price, maxTickets: CFG.maxTickets, prizes: CFG.prizes, jackpotTiers: CFG.jackpotTiers, startPot: CFG.startPot, potPerTicket: CFG.potPerTicket },
    refund: refundInfo && Date.now() - refundInfo.ts < 7 * 864e5 ? refundInfo : null,
    history: Object.values(hist || {}).sort((x, y) => (y.id > x.id ? 1 : -1)),
  };
}

// Ein Schein für eine Ziehung (r = { id, closeAt })
async function buyOne(env, db, d, r, n, s) {
  const tid = crypto.randomUUID().slice(0, 8);
  // a) Schein reservieren (unbezahlt). Annahmeschluss und Scheinlimit werden ATOMAR im selben ETag-Schreibvorgang geprüft.
  await db.mutate(tPath(r.id, d), async cur => {
    if (Date.now() >= r.closeAt) throw new Error('Annahmeschluss ist vorbei.');
    const now = Date.now();
    const list = (await readTickets(env, r.id, d, cur)).filter(t => t.paid || now - t.ts < CFG.staleSec * 1000);
    if (list.length >= CFG.maxTickets) throw new Error(`Maximal ${CFG.maxTickets} Scheine pro Ziehung.`);
    if (list.some(t => t.s === s && t.n.join() === n.join())) throw new Error('Genau diesen Schein hast du für diese Ziehung schon.');
    list.push({ id: tid, n, s, ts: now, paid: false });
    return { next: await sealNode(env, r.id, d, list), out: true };
  });
  // b) Einsatz abbuchen (strikt). Scheitert das, wird die Reservierung wieder entfernt.
  try { await pay(db, d, -CFG.price, true); }
  catch (e) {
    await db.mutate(tPath(r.id, d), async cur => { const list = (await readTickets(env, r.id, d, cur)).filter(t => t.id !== tid); return { next: list.length ? await sealNode(env, r.id, d, list) : null, out: true }; });
    throw e;
  }
  // c) Schein als bezahlt markieren. Fehlt er (Reservierung verfallen), wird der Einsatz zurückgebucht.
  const ok = await db.mutate(tPath(r.id, d), async cur => {
    const list = await readTickets(env, r.id, d, cur), t = list.find(x => x.id === tid);
    if (!t) return { next: cur, out: false };
    t.paid = true;
    return { next: await sealNode(env, r.id, d, list), out: true };
  });
  if (!ok) { await pay(db, d, CFG.price, false); throw new Error('Die Reservierung ist abgelaufen, dein Einsatz wurde zurückgebucht. Bitte nochmal versuchen.'); }
}

// b.rounds = Liste von Ziehungs-IDs (Datum), z. B. ["2026-12-02","2026-12-06"]. Ohne Angabe: die nächste Ziehung.
async function buy(env, db, d, b) {
  await ensureDraw(env, db);
  const c = await getCurrent(db), win = windowOf(c), now = Date.now();
  const want = Array.isArray(b.rounds) && b.rounds.length ? [...new Set(b.rounds.map(String))] : [c.id];
  const picked = want.map(id => win.find(r => r.id === id));
  if (picked.some(r => !r)) throw new Error('Diese Ziehung ist noch nicht offen.');
  const closed = picked.find(r => now >= r.closeAt);
  if (closed) throw new Error(`Annahmeschluss für ${dayLabel(closed.id)} ist vorbei. Wähle die nächste Ziehung.`);
  const pts = await db.get(`press/garden/${d}/points`), need = CFG.price * picked.length;
  if ((Number.isFinite(pts) ? pts : 0) < need) throw new Error(`Für ${picked.length} Schein${picked.length > 1 ? 'e' : ''} brauchst du ${need} Gurkenpunkte.`);
  const { n, s } = b.quick ? quickPick() : validatePick(b.numbers, b.sz);
  const done = [];
  for (const r of picked) {
    try { await buyOne(env, db, d, r, n, s); done.push(r); }
    catch (e) { throw new Error(done.length ? `Für ${done.map(x => dayLabel(x.id)).join(', ')} gekauft, für ${dayLabel(r.id)} nicht: ${e.message}` : e.message); }
  }
  return { ...(await status(env, db, d)), bought: { n, s, days: picked.map(r => r.id) } };
}

async function lotto(env, db, d, b) {
  const a = String(b.action || 'status');
  if (a === 'status') return status(env, db, d);
  if (a === 'draw') return status(env, db, d);   // prüft die Fälligkeit und zieht bei Bedarf, ist idempotent
  if (a === 'buy') return buy(env, db, d, b);
  throw new Error('Unbekannte Lotto-Aktion.');
}
const cron = (env, db) => ensureDraw(env, db);
const isFree = b => ['status', 'draw'].includes(String(b.action || 'status')); // zählen nicht gegen das Tageslimit

const _t = { atBerlin, nextRoundId, nextDrawAfter, roundInfo };
export { lotto, cron, isFree, evaluate, CFG, _t };
