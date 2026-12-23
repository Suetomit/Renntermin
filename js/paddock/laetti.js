// Lätti-Einlauf: beim ersten Besuch im Media-Pen und beim Start eines Interviews, per Tipp überspringbar.
import { get, set } from './settings.js';
const ruhig = matchMedia('(prefers-reduced-motion: reduce)');
export function einlauf(nurEinmal) {
  if (!get('animationsEnabled') || ruhig.matches || document.getElementById('pdEinlauf')) return;
  try { if (nurEinmal && sessionStorage.getItem('pdLaetti')) return; sessionStorage.setItem('pdLaetti', '1'); } catch (e) { /* egal */ }
  const d = document.createElement('div');
  d.id = 'pdEinlauf';
  d.innerHTML = '<div><b>Lätti</b><span>live aus dem Media-Pen</span><small>Tippen zum Überspringen</small></div>';
  d.onclick = () => d.remove();
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 2200);
}
document.getElementById('pressModule').addEventListener('click', e => { if (e.target.closest('[data-act="start"]')) einlauf(false); });

// Schalter für alle Animationen, unter den Stationen auf der Startseite
const knopf = document.createElement('button');
knopf.className = 'mini';
const text = () => { knopf.textContent = `Animationen: ${get('animationsEnabled') ? 'an' : 'aus'}`; };
knopf.onclick = () => { set('animationsEnabled', !get('animationsEnabled')); text(); };
text();
document.getElementById('pdMap').after(knopf);
