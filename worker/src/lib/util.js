// =====================================================================================
// lib/util.js - kleine Hilfsfunktionen, die mehrere Dateien brauchen
// =====================================================================================

// Wartet kurz (wird z.B. bei Firebase-Konflikten und überlasteter KI gebraucht)
export const sleep = ms => new Promise(r => setTimeout(r, ms));

// Firebase liefert Listen manchmal als Array, manchmal als Objekt {id: wert}. Das hier macht immer ein Array draus.
export const arr = v => (v ? (Array.isArray(v) ? v : Object.values(v)) : []).filter(Boolean);

// Aus einem Text eine feste Zahl machen (damit "Zufall" pro Tag/Fahrer immer gleich ausfällt)
export const hashStr = str => [...str].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 2147483647, 7);
// Mischt eine Liste immer gleich, wenn der "seed" gleich ist (Quiz-Antworten, Tagesklatsch-Blickwinkel)
export function seededShuffle(arr, seed) {
  const a = [...arr]; let x = seed % 2147483647 || 1;
  const rnd = () => (x = (x * 48271) % 2147483647) / 2147483647;
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
