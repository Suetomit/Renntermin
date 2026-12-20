// =====================================================================================
// bots/lib/gemini.mjs - Anfragen an die KI (Google Gemini) für die Bots
// =====================================================================================
// Benötigt das GitHub-Secret GEMINI_API_KEY. Optional: GEMINI_MODEL, GEMINI_FALLBACK_MODEL.
// Bei Überlastung (5xx) wird mehrfach neu versucht, danach das Ausweich-Modell genutzt.
// (Der Cloudflare-Worker hat eine eigene Version, weil er in einer anderen Umgebung läuft.)
const MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function gemini(system, prompt) {
  const models = [MODEL, process.env.GEMINI_FALLBACK_MODEL || 'gemini-flash-lite-latest'];
  let busy = false, quota = false;
  for (const model of models) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.95, maxOutputTokens: 800, responseMimeType: 'application/json' },
        }),
      });
      if (r.ok) {
        const j = await r.json();
        const txt = (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
        return JSON.parse(txt.replace(/```json|```/g, '').trim());
      }
      if (r.status === 429) { quota = true; break; }
      if (r.status === 404) break;
      if (r.status >= 500) { busy = true; await sleep(2000 * (attempt + 1)); continue; }
      throw new Error(`Gemini ${r.status}: ${(await r.text()).slice(0, 200)}`);
    }
  }
  if (quota && !busy) throw new Error('Gemini-Kontingent aufgebraucht (429)');
  throw new Error('Gemini überlastet oder nicht erreichbar - beim nächsten Lauf nochmal');
}
