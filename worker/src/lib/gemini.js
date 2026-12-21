// =====================================================================================
// lib/gemini.js - Anfragen an die KI (Google Gemini) für Lätti
// =====================================================================================
// Benötigt das Secret GEMINI_API_KEY. Optional: GEMINI_MODEL und GEMINI_FALLBACK_MODEL.
// Ist Gemini überlastet (Fehler 5xx), wird kurz erneut versucht und danach das Ausweich-Modell genutzt.
import { sleep } from './util.js';

// Ruft Gemini auf. Bei Überlastung (5xx) kurz erneut versuchen, danach auf ein Ausweich-Modell wechseln.
// temp = "Kreativität" (0 streng ... 1 frei). Standard 0.9 wie bisher; das Interview nutzt weniger, damit Lätti sachlich bleibt.
export async function gemini(env, system, contents, json = false, temp = 0.9) {
  const models = [env.GEMINI_MODEL || 'gemini-flash-latest', env.GEMINI_FALLBACK_MODEL || 'gemini-flash-lite-latest'];
  let busy = false, quota = false;
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents,
          generationConfig: { temperature: temp, maxOutputTokens: 1500, ...(json ? { responseMimeType: 'application/json' } : {}) },
        }),
      });
      if (r.ok) {
        const j = await r.json();
        return (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
      }
      if (r.status === 429) { quota = true; break; }              // Kontingent leer -> nächstes Modell
      if (r.status === 404) break;                                // Modellname unbekannt -> nächstes Modell
      if (r.status >= 500) { busy = true; await sleep(700 * (attempt + 1)); continue; } // überlastet -> erneut versuchen
      throw new Error(`Gemini ${r.status}: ${(await r.text()).slice(0, 200)}`);
    }
  }
  if (busy) throw new Error('Lätti ist gerade überlastet (Google-Server ausgelastet). Bitte in ein paar Sekunden nochmal senden.');
  if (quota) throw new Error('Lätti macht gerade Pause (KI-Kontingent aufgebraucht) - versuch es später nochmal.');
  throw new Error('Kein KI-Modell erreichbar. Prüfe GEMINI_MODEL und GEMINI_API_KEY im Worker.');
}

export async function analyze(env, system, content) {
  const out = await gemini(env, system, [{ role: 'user', parts: [{ text: content }] }], true);
  return JSON.parse(out.replace(/```json|```/g, '').trim());
}
