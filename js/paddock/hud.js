// HUD: Profilbild, Gurken-Punkte, Live, Animations-Schalter. Liest nur, schreibt nichts nach Firebase.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import { getDatabase, ref, onValue } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import { FIREBASE_CONFIG } from '../config.js';
import { DEF } from '../shared/constants.js';
import { img } from '../shared/assets.js';
import { get, set } from './settings.js?v=12';
export const db = getDatabase(initializeApp(FIREBASE_CONFIG, 'paddock'));
export let roster = DEF;
let garden = {}, live = false, last = '';
export const ich = () => { try { return String(JSON.parse(localStorage.getItem('pressLogin'))?.name || '').replace(/[<>&"]/g, ''); } catch (e) { return ''; } };
function draw() {
  const n = ich(), d = roster.find(x => x.human === n), an = get('animationsEnabled');
  document.body.classList.toggle('pd-still', !an);
  const bild = d?.photo ? `<img class="pd-av" src="${img(d.photo)}" alt="">` : n ? `<span class="pd-av">${n[0]}</span>` : '';
  const html = `<button class="mini pd-back" data-pd="paddock">‹ Paddock</button>${bild}<span class="sp">${n ? `<b>${n}</b> · ${Number(garden[n]?.points) || 0} Gurken-Punkte` : '<button class="mini" id="pdIn">Anmelden</button>'}</span>${live ? '<span class="live">LIVE</span>' : ''}<button class="pd-sw${an ? ' on' : ''}" id="pdAnim" title="Animationen an/aus" aria-pressed="${an}"></button>${n ? '<button class="mini" id="pdOut" title="Abmelden" aria-label="Abmelden"><svg class="pdi" viewBox="0 0 24 24"><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/></svg></button>' : ''}<button class="mini" id="pdMode">${get('echtModus') ? 'Echt' : 'Nur lesen'}</button>`;
  if (html !== last) document.getElementById('pdHud').innerHTML = last = html;
}
document.getElementById('pdHud').addEventListener('click', e => {
  // Das Icon im Knopf ist auch ein Klickziel, deshalb closest()
  if (e.target.closest('#pdOut')) {
    localStorage.removeItem('pressLogin');
    sessionStorage.removeItem('pdGast');
    window.dispatchEvent(new Event('pd:anmelden'));
  }
  if (e.target.id === 'pdMode') set('echtModus', !get('echtModus'));
  if (e.target.id === 'pdAnim') set('animationsEnabled', !get('animationsEnabled'));
  if (e.target.id === 'pdIn') window.dispatchEvent(new Event('pd:anmelden'));
  draw();
});
onValue(ref(db, 'driverRoster'), s => { const v = s.val(); if (v) roster = Object.values(v); draw(); });
onValue(ref(db, 'press/garden'), s => { garden = s.val() || {}; draw(); });
onValue(ref(db, 'liveTiming/sessionActive'), s => { live = !!s.val(); draw(); });
setInterval(draw, 1500);
draw();
