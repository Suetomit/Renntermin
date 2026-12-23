// Hinweise an den Stationen. Liest nur; Gießen/Quiz/Klatsch/Karten kommen aus den roten Punkten des Garten-Moduls.
import { ref, onValue, query, limitToLast } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import { db } from './hud.js';
import { get, set } from './settings.js';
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
}
setInterval(draw, 700);
