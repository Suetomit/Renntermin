// =====================================================================================
// index.js - Einstiegspunkt des Cloudflare-Workers "laetti-press"
// =====================================================================================
// So hängen die 4 Systeme zusammen:
//   Browser (GitHub Pages) --POST JSON (Fahrer + PIN)--> DIESER WORKER --REST--> Firebase Realtime Database
//   Das Telemetrie-Skript (lokal) und die Bots (GitHub Actions) sprechen direkt mit Firebase, nicht mit dem Worker.
//
// Was hier passiert:  1) Route erkennen  2) PIN prüfen  3) Tageslimit prüfen  4) Route ausführen
//
// Routen (alle POST): /chat (Interview) /story /answer /cover (Lätti)  /claim (Gurkengarten)  /quiz  /buy /melt (Karten)
//                     /roulette /blackjack (Casino)  /lotto  /predict
//
// Einstellungen in Cloudflare (Settings -> Variables and Secrets), NICHT im Code:
//   DRIVER_PINS      (Secret) z.B. {"Timo":"1234","Pascale":"5678",...}
//   GEMINI_API_KEY   (Secret) Key aus Google AI Studio
//   CASINO_KEY       (Secret) Base64 von 32 Zufallsbytes, verschlüsselt Casino/Lotto/Quiz-Daten
//   FIREBASE_DB_URL  (Variable) steht in worker/wrangler.jsonc
//   Optional: FIREBASE_SERVICE_ACCOUNT (Secret), GEMINI_MODEL, GEMINI_FALLBACK_MODEL, QUIZ_KEY, LOTTO_KEY, PREDICT_ADMINS
import { LIMITS, DAILY_CRON } from './config.js';
import { mkdb } from './lib/firebase.js';
import { story, answer } from './routes/press.js';
import { chat } from './routes/interview.js';
import { cover, coverImage, dailyCheck } from './lib/cover.js';
import { claim } from './routes/garden.js';
import { quiz } from './routes/quiz.js';
import { buy, melt } from './routes/cards.js';
import { casinoRoutes } from './routes/casino.js';
import * as LOTTO_W from './routes/lotto.js';
import * as PREDICT_W from './routes/predict.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });

const ROUTES = { chat, story, answer, cover, claim, quiz, buy, melt, ...casinoRoutes, lotto: LOTTO_W.lotto, predict: PREDICT_W.predict };

export default {
  async fetch(req, env, ctx) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    // Einzige GET-Adresse: das Titelblatt-Bild (öffentlich, die Seite lädt es als Hintergrund). Alles andere ist POST mit PIN.
    const gm = req.method === 'GET' && new URL(req.url).pathname.match(/^\/cover\/(\d{4}-\d{2}-\d{2})$/);
    if (gm) { try { return await coverImage(mkdb(env), gm[1]); } catch (e) { return J({ error: String(e.message || e) }, 500); } }
    if (req.method !== 'POST') return J({ error: 'Nur POST erlaubt.' }, 405);
    const route = new URL(req.url).pathname.replace(/\//g, '');
    if (!ROUTES[route]) return J({ error: 'Unbekannte Route.' }, 404);
    let b;
    try { b = await req.json(); } catch { return J({ error: 'Ungültiges JSON.' }, 400); }

    let pins = {};
    try { pins = JSON.parse(env.DRIVER_PINS || '{}'); } catch { return J({ error: 'DRIVER_PINS ist kein gültiges JSON.' }, 500); }
    const d = String(b.driver || '');
    if (!Object.prototype.hasOwnProperty.call(pins, d) || String(pins[d]) !== String(b.pin)) return J({ error: 'Name oder PIN falsch.' }, 401);

    try {
      const db = mkdb(env);
      const usagePath = `press/usage/${d}/${new Date().toISOString().slice(0, 10)}/${route}`;
      const free = (route === 'lotto' && LOTTO_W.isFree(b)) || (route === 'predict' && PREDICT_W.isFree(b)); // Status-Abfragen (Polling) nicht zählen
      const used = free ? 0 : ((await db.get(usagePath)) || 0);
      if (!free && used >= LIMITS[route]) return J({ error: `Tageslimit für "${route}" erreicht (${LIMITS[route]}).` }, 429);
      const out = await ROUTES[route](env, db, d, b, ctx);
      if (!free) await db.put(usagePath, used + 1);
      return J(out);
    } catch (e) {
      return J({ error: String(e.message || e) }, 500);
    }
  },
  // Cron-Trigger: Mittwochs und sonntags 17:05, 18:05 und 19:05 UTC, also Cron "5 17,18,19 * * 3,0" (deckt 19:00 Uhr Berlin in Sommer- und Winterzeit ab, außerhalb der Fälligkeit passiert nichts)
  async scheduled(event, env, ctx) {
    // Zweiter Cron (täglich): Titelblatt-Check. Der Lotto-Cron läuft unverändert nur zu seinen eigenen Zeiten.
    if (event.cron === DAILY_CRON) { ctx.waitUntil((async () => { try { await dailyCheck(env, mkdb(env)); } catch (e) { console.error('Titelblatt-Cron:', e); } })()); return; }
    ctx.waitUntil((async () => { try { await LOTTO_W.cron(env, mkdb(env)); } catch (e) { console.error('Lotto-Cron:', e); } })());
  },
};
