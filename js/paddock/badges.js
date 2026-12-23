// Hinweise an den Stationen. Liest nur; Gießen/Quiz/Klatsch/Karten kommen aus den roten Punkten des Garten-Moduls.
import { ref, onValue, query, limitToLast } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import { db } from './hud.js?v=7';
import { get, set } from './settings.js?v=7';
let T = null, ab = {}, news = 0, live = false;
onValue(ref(db, 'renntermin'), s => { T = s.val() || {}; });
onValue(ref(db, 'availabilityDeclined'), s => { ab = s.val() || {}; });
onValue(query(ref(db, 'press/news'), limitToLast(1)), s => { news = Math.max(0, ...Object.values(s.val() || {}).map(n => n.ts || 0)); });
onValue(ref(db, 'liveTiming/sessionActive'), s => { live = !!s.val(); });

const dot = tab => !!document.querySelector(`#gardenModule [data-tab="${tab}"] [aria-label="neu"]`);
function terminOffen() {
  if (!T || T.confirmedDate) return false;
  let me = '';
  try { me = JSON.parse(localStorage.getItem('pressLogin'))?.name || ''; } catch (e) { /* abgemeldet */ }
  if (!me) return true;
  const eingetragen = Object.values(T.persons || {}).some(p => p.name === me && p.slots?.length);
  return !eingetragen && !(ab[me] && Date.now() - ab[me] < 14 * 864e5);
}
function draw() {
  if (location.hash.startsWith('#presse') && news) set('newsSeen', news);
  const B = {
    pit: live && 'Live', leitung: terminOffen() && 'Termin offen',
    presse: news > (get('newsSeen') || 0) ? 'Neue Lätti-Meldung' : dot('gossip') && 'Neuer Klatsch',
    garten: dot('garden') ? 'Gießen fällig' : dot('quiz') && 'Quiz offen', vip: dot('cards') && 'Pack bezahlbar',
  };
  document.querySelectorAll('#pdMap [data-pd],#pdNav [data-pd]').forEach(b => {
    const t = B[b.dataset.pd] || '';
    if ((b.dataset.badge || '') !== t) b.dataset.badge = t;
  });
  // Live-Info an den Gebäuden: aus der schon gezeichneten Startseite gelesen, keine eigene Logik
  const txt = q => document.querySelector('#homeMain ' + q)?.textContent.trim() || '';
  const chips = document.querySelectorAll('#homeMain .hero .chip');
  const info = {
    pit: live ? 'Session läuft' : txt('.hero h1'),
    leitung: chips.length ? `${document.querySelectorAll('#homeMain .hero .chip.ok').length} von ${chips.length} eingetragen` : txt('.hero .when'),
    daten: txt('.row b') && `Führt: ${txt('.row b')}`,
    presse: txt('.news li').replace(/^[^\p{L}\p{N}]+/u, ''),
    garten: 'Gießen · Quiz · Liga', vip: 'Casino · Lotto · Karten',
  };
  document.querySelectorAll('#pdMap [data-pd] small').forEach(el => {
    const t = info[el.closest('[data-pd]').dataset.pd] || '';
    if (el.textContent !== t) el.textContent = t;
  });
  // "Jetzt wichtig": auch Hinweise an Gebäuden, die gerade außerhalb des Bildschirms liegen
  const todo = document.getElementById('pdTodo');
  const html = Object.entries(B).filter(([, t]) => t).map(([id, t]) => `<button class="mini" data-pd="${id}">${t} ›</button>`).join('');
  if (todo && todo.dataset.html !== html) todo.innerHTML = todo.dataset.html = html;
}
setInterval(draw, 700);
