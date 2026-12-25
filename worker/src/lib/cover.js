// =====================================================================================
// lib/cover.js - Titelblatt-Bild für die Top-News des Tages
// =====================================================================================
// Ablauf:
//   1) Jedes Interview-Ende (WRAP) liefert eine Schlagzeile mit Priorität und einem englischen Bild-Prompt.
//      queueCover() merkt sich pro Tag nur die wichtigste (press/cover/<Datum>, Status "candidate").
//   2) Das Bild wird höchstens EINMAL pro Tag erzeugt (generateCover):
//        - sofort, wenn die Priorität >= IMAGE.HIGH_PRIO ist, oder
//        - beim täglichen Check (Cron ab 21 Uhr Berlin bzw. Route /cover) für die wichtigste Meldung des Tages.
//   3) Das Bild (ohne Text!) liegt als Base64 in press/coverImages/<Datum> und wird über GET /cover/<Datum> ausgeliefert.
//      Diese Adresse steht als imageUrl in press/cover/<Datum>. Die deutsche Schlagzeile legt die Website per HTML/CSS darüber.
// Firebase-Pfade (nur der Worker schreibt):
//   press/cover/<Datum>        { newsId, headline, driver, team, prio, imagePrompt, status, imageUrl?, tries?, ts }
//   press/coverImages/<Datum>  { b64, mime, ts }
// Status: candidate (wartet) -> working (wird gerade erzeugt) -> done | failed (max. 3 Versuche)
import { IMAGE } from '../config.js';
import { gemini } from './gemini.js';
import { berlinNow } from './time.js';

const CORS = { 'Access-Control-Allow-Origin': '*' };

// Wichtigste Meldung des Tages vormerken (höhere Priorität ersetzt die bisherige; ist das Bild schon da, bleibt es dabei)
export async function queueCover(env, db, ctx, c) {
  const top = await db.mutate(`press/cover/${c.date}`, cur => {
    if (cur && (cur.status === 'done' || cur.status === 'working' || (cur.prio || 0) >= c.prio)) return { next: cur, out: false };
    return { next: { newsId: c.newsId, headline: c.headline, summary: c.summary || '', facts: c.facts || '', driver: c.driver, team: c.team || null, prio: c.prio, imagePrompt: c.imagePrompt, status: 'candidate', ts: Date.now() }, out: true };
  });
  if (top && c.prio >= IMAGE.HIGH_PRIO) {
    const job = generateCover(env, db, c.date).catch(e => console.error('Titelblatt:', e.message || e));
    if (ctx && ctx.waitUntil) ctx.waitUntil(job); else await job; // im Hintergrund, die Interview-Antwort wartet nicht auf das Bild
  }
  return top;
}

function toB64(buf) {
  const u = new Uint8Array(buf); let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}

// Bild-Prompt schreiben lassen: eine eigene, kurze KI-Anfrage nur dafür (läuft höchstens einmal pro Tag, im Hintergrund).
// Sie bekommt Schlagzeile, Artikeltext und Fakten und muss das EREIGNIS der Meldung als Szene übersetzen. Schlägt sie fehl,
// gilt der Entwurf aus dem Interview (c.imagePrompt) oder eine neutrale Szene mit den Teamfarben.
const SCENE_SYSTEM = 'Du bist Bildredakteurin eines Motorsport-Magazins und schreibst einen Bild-Prompt (Englisch, 30-50 Wörter) für ein KI-Bildmodell. ' +
  'Das Titelbild muss das konkrete Ereignis der Schlagzeile zeigen, sodass man ohne Text erkennt, worum es geht. Regeln: ' +
  'Jedes Auto ist ein Formel-1-Wagen: schreibe immer "Formula 1 car", nie nur "car" oder "race car". ' +
  '1) Nenne das Hauptmotiv zuerst. 2) Übersetze das Ereignis in eine Szene: Duell, Streit oder Stichelei = zwei Rennwagen Rad an Rad in den Teamfarben der beiden Beteiligten; ' +
  'Sieg = Siegerauto im Parc fermé mit Pokal und Konfetti; Ausfall oder Unfall = qualmendes Auto im Kiesbett vor Reifenstapeln; Strafe = Wagen auf der Streckenbegrenzung, Kommissare am Rand; ' +
  'Aufholjagd = Auto überholt in einer Kurve; Versprechen oder Ausrede = einsames Auto in der geöffneten Garage. ' +
  '3) Nenne Teamfarben der Autos und die Strecke (typisches Umfeld, Wetter nur wenn es passt). ' +
  '4) Keine Fahrernamen, kein Text, keine Zahlen, keine Logos, keine erkennbaren Gesichter (Fahrer nur mit Helm oder gar nicht). Antworte NUR mit dem Prompt.';
async function scenePrompt(env, c) {
  const fallback = String(c.imagePrompt || '').trim() || 'A Formula 1 car on a racetrack at dusk, dramatic light';
  try {
    const out = String(await gemini(env, SCENE_SYSTEM, [{ role: 'user', parts: [{ text:
      `SCHLAGZEILE: ${c.headline}\nARTIKEL: ${c.summary || '-'}\nFAKTEN: ${c.facts || '-'}\nENTWURF AUS DEM INTERVIEW: ${c.imagePrompt || '-'}` }] }], false, 0.7)).replace(/["`]/g, '').trim();
    return out.length >= 30 && out.length <= 600 ? out : fallback;
  } catch (e) { console.error('Bild-Prompt:', e.message || e); return fallback; }
}

// Bildmodelle malen bei "race car" gern GT- oder Sportwagen. Darum steht die Beschreibung eines Formel-1-Wagens immer
// vorne (dort wirkt sie am stärksten), und allgemeine Wörter für Autos werden ersetzt.
const F1 = 'Formula 1 single-seater with four exposed open wheels outside the narrow body, open cockpit with halo bar, long pointed nose, wide front wing, tall rear wing. ';
const f1Prompt = p => F1 + p.replace(/(?<!Formula (?:1|One) |safety )\b(?:race ?|racing |sports ?)?car(s?)\b/gi, 'Formula 1 car$1');

// Bild erzeugen. Flux liefert { image: base64 }, Stable-Diffusion-Modelle liefern die Bild-Bytes direkt.
async function runModel(env, prompt) {
  const sd = /stable-diffusion/.test(IMAGE.MODEL);
  const text = f1Prompt(prompt);
  const input = sd
    ? { prompt: text, negative_prompt: 'GT car, sports car, sedan, covered wheels, roof, text, letters, logo, watermark, face', width: 1024, height: 576, num_steps: 8 }
    : { prompt: text, steps: IMAGE.STEPS };
  const out = await env.AI.run(IMAGE.MODEL, input);
  if (out && typeof out.image === 'string') return { b64: out.image, mime: 'image/jpeg' };
  return { b64: toB64(await new Response(out).arrayBuffer()), mime: 'image/png' };
}

// Erzeugt das Bild für den angegebenen Tag, falls es eine vorgemerkte Meldung gibt und noch kein Bild existiert.
export async function generateCover(env, db, date) {
  if (!env.AI) throw new Error('Workers-AI-Binding "AI" fehlt (siehe worker/wrangler.jsonc).');
  const claim = await db.mutate(`press/cover/${date}`, cur => {   // "Ich mache das jetzt", damit zwei Läufe nicht doppelt erzeugen
    if (!cur || cur.status === 'done' || (cur.status === 'failed' && (cur.tries || 0) >= 3)) return { next: cur, out: null };
    if (cur.status === 'working' && Date.now() - (cur.workingTs || 0) < 3 * 60000) return { next: cur, out: null };
    return { next: { ...cur, status: 'working', workingTs: Date.now() }, out: cur };
  });
  if (!claim) return null;
  try {
    const scene = await scenePrompt(env, claim);
    await db.mutate(`press/cover/${date}`, cur => ({ next: { ...cur, imagePromptFinal: scene }, out: true })); // zum Nachlesen: was wurde dem Bildmodell wirklich geschickt?
    const { b64, mime } = await runModel(env, `${scene}. ${IMAGE.STYLE}`.slice(0, 2000));
    await db.put(`press/coverImages/${date}`, { b64, mime, ts: Date.now() });
    const url = `${String(env.PUBLIC_URL || '').replace(/\/$/, '')}/cover/${date}`;
    await db.mutate(`press/cover/${date}`, cur => ({ next: { ...cur, status: 'done', imageUrl: url, generatedAt: Date.now(), model: IMAGE.MODEL }, out: true }));
    // Aufräumen: nur die letzten IMAGE.KEEP Bilder behalten
    const keys = Object.keys((await db.get('press/coverImages', '?shallow=true')) || {}).sort();
    for (const k of keys.slice(0, Math.max(0, keys.length - IMAGE.KEEP))) await db.put(`press/coverImages/${k}`, null);
    return { date, imageUrl: url };
  } catch (e) {
    await db.mutate(`press/cover/${date}`, cur => ({ next: { ...cur, status: 'failed', tries: (cur.tries || 0) + 1, error: String(e.message || e).slice(0, 150) }, out: true }));
    throw e;
  }
}

// Täglicher Check (Cron und Route /cover). Ohne force erst ab IMAGE.DAILY_HOUR Uhr Berliner Zeit.
export async function dailyCheck(env, db, force = false) {
  const { date, hour } = berlinNow();
  if (!force && hour < IMAGE.DAILY_HOUR) return null;
  return generateCover(env, db, date);
}

// Route /cover (POST, mit Fahrer + PIN): Daily-Check von Hand auslösen, z.B. zum Testen. Läuft pro Fahrer höchstens 3x pro Tag.
export async function cover(env, db) {
  const { date } = berlinNow();
  let error = null;
  try { await dailyCheck(env, db, true); } catch (e) { error = String(e.message || e); }
  const c = await db.get(`press/cover/${date}`);
  return { date, status: c ? c.status : 'keine Meldung', headline: c ? c.headline : null, imageUrl: c ? c.imageUrl || null : null, error };
}

// GET /cover/<Datum>: liefert das Bild (öffentlich, ohne PIN, damit die Seite es als Hintergrund laden kann)
export async function coverImage(db, date) {
  const img = await db.get(`press/coverImages/${date}`);
  if (!img || !img.b64) return new Response('Kein Bild.', { status: 404, headers: { ...CORS, 'Cache-Control': 'no-store' } });
  const bytes = Uint8Array.from(atob(img.b64), c => c.charCodeAt(0));
  return new Response(bytes, { headers: { ...CORS, 'Content-Type': img.mime || 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable' } });
}
