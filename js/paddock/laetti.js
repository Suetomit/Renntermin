// Pressekonferenz: eine unkenntliche Person setzt sich vor die Presse. Per Tipp überspringbar.
import { get } from './settings.js?v=11';
const ruhig = matchMedia('(prefers-reduced-motion: reduce)');
const mikro = x => `<path d="M${x} 150l6-22" stroke="#777" stroke-width="3"/><circle cx="${x + 7}" cy="125" r="6" fill="#222" stroke="#999"/>`;
const SZENE = `<svg viewBox="0 0 320 220"><path fill="#1d2b45" d="M20 10h280v140H20z"/><path stroke="#ffd23f" stroke-width="2" stroke-dasharray="14 26" opacity=".35" d="M30 35h260M50 70h240M30 105h260"/><g class="pd-mann" fill="#05070a"><circle cx="160" cy="68" r="24"/><path d="M112 165c0-85 96-85 96 0z"/></g><path fill="#31413a" d="M40 150h240v55H40z"/>${mikro(130)}${mikro(155)}${mikro(180)}<g class="pd-blitz" fill="#fff"><circle cx="45" cy="190" r="14"/><circle cx="278" cy="175" r="11"/></g></svg>`;
export function einlauf(nurEinmal) {
  if (!get('animationsEnabled') || ruhig.matches || document.getElementById('pdEinlauf')) return;
  try { if (nurEinmal && sessionStorage.getItem('pdLaetti')) return; sessionStorage.setItem('pdLaetti', '1'); } catch (e) { /* egal */ }
  const d = document.createElement('div');
  d.id = 'pdEinlauf';
  d.innerHTML = `${SZENE}<b>Pressekonferenz</b><small>Tippen zum Überspringen</small>`;
  d.onclick = () => d.remove();
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 3600);
}
document.getElementById('pressModule').addEventListener('click', e => { if (e.target.closest('[data-act="start"]')) einlauf(false); });
