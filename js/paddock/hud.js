// HUD: Fahrer, Gurkenpunkte, Live-Anzeige. Liest nur, schreibt nichts nach Firebase.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import { getDatabase, ref, onValue } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import { FIREBASE_CONFIG } from '../config.js';
import { get, set } from './settings.js';
export const db = getDatabase(initializeApp(FIREBASE_CONFIG, 'paddock'));
let garden = {}, live = false, last = '';
function draw() {
  let n = '';
  try { n = JSON.parse(localStorage.getItem('pressLogin'))?.name || ''; } catch (e) { /* abgemeldet */ }
  const safe = n.replace(/[<>&"]/g, '');
  const html = `<img src="bilder/allgemein/logo.png" alt=""><span class="sp">${safe ? `<b>${safe}</b>, ${Number(garden[n]?.points) || 0} Punkte` : 'Nicht angemeldet'}</span>${live ? '<span class="live">LIVE</span>' : ''}<button class="mini" id="pdMode">${get('echtModus') ? 'Echt-Modus' : 'Nur lesen'}</button>`;
  if (html !== last) document.getElementById('pdHud').innerHTML = last = html;
}
document.getElementById('pdHud').addEventListener('click', e => { if (e.target.id === 'pdMode') { set('echtModus', !get('echtModus')); draw(); } });
onValue(ref(db, 'press/garden'), s => { garden = s.val() || {}; draw(); });
onValue(ref(db, 'liveTiming/sessionActive'), s => { live = !!s.val(); draw(); });
setInterval(draw, 2000);
draw();
