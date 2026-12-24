// Anpassungen nur für die Beta: Status-Chips, Icons statt Emoji-Tabs, Login-Abgleich.
import { icon } from './stations.js?v=10';

// main.js zeichnet in der Beta nur die sichtbare Ansicht (spart bei Live-Daten Leistung)
window.gcNurAktiv = true;

// main.js fragt diese Funktion ab, falls es sie gibt (index.html hat sie nicht)
window.gcStatusTag = d => {
  const t = d.stale ? 'OFF' : [4, 6, 7].includes(d.resultStatus) ? 'DNF' : d.resultStatus === 5 ? 'DSQ' : '';
  return t ? `<span class="pd-chip${t === 'OFF' ? ' off' : ''}">${t}</span>` : '';
};

const P = {
  liga: 'M7 4h10v5a5 5 0 01-10 0zM12 14v5M8 20h8M7 6H4c0 3 1 4 3 4M17 6h3c0 3-1 4-3 4',
  garden: 'M12 21v-9M12 12C6 12 5 7 5 5c5 0 7 3 7 7zM12 14c5 0 7-3 7-7-4 0-7 2-7 7z',
  quiz: 'M9 9a3 3 0 115 2c-1.500 1-2 1.500-2 3M12 18v.5',
  cards: 'M8 4h11v14H8zM5 7v14h11', casino: 'M5 5h14v14H5zM9 9h.1M15 15h.1M12 12h.1',
  lotto: 'M3 7h18v4a2 2 0 000 4v3H3v-3a2 2 0 000-4z', predict: 'M4 17l5-6 4 3 7-8M15 6h5v5',
  news: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5', fragen: 'M4 5h16v11H9l-5 4z',
  story: 'M4 20l1-5L16 4l4 4L9 19z', chat: 'M9 5a3 3 0 016 0v6a3 3 0 01-6 0zM5 11a7 7 0 0014 0M12 18v3',
  profile: 'M12 4a4 4 0 110 8 4 4 0 010-8zM4 21c1-8 15-8 16 0',
};
// Die Module zeichnen sich per innerHTML neu, deshalb beobachten und jedes Mal nachbessern
for (const id of ['gardenModule', 'pressModule']) {
  const root = document.getElementById(id);
  new MutationObserver(() => { root.querySelectorAll('[data-act=tab],[data-act=cardsTab],.card-title>span:first-child').forEach(b => {
    if (b.dataset.pdi) return;
    b.dataset.pdi = 1;
    const t = b.firstChild;
    if (t?.nodeType === 3) t.nodeValue = t.nodeValue.replace(/^[^\p{L}]+/u, '');
    if (b.dataset.tab === 'liga' && t?.nodeType === 3) t.nodeValue = 'Gurken-Liga';
    if (P[b.dataset.tab]) b.insertAdjacentHTML('afterbegin', icon({ icon: P[b.dataset.tab] }));
  });
    if (id === 'gardenModule') umzug(root);
  }).observe(root, { childList: true, subtree: true });
}

const read = () => { try { return localStorage.getItem('pressLogin'); } catch (e) { return null; } };
let last = read();
setInterval(() => { if (read() !== last) { last = read(); window.dispatchEvent(new Event('gc:login')); } }, 700);

// Klatsch, Gurken-Liga und VIP zeichnet weiter das Garten-Modul. Hier bekommen sie nur ihre eigene Überschrift.
function umzug(root) {
  const h = location.hash, klatsch = h === '#presse/1';
  const name = klatsch ? 'Tagesklatsch' : h.startsWith('#vip') ? 'VIP-Lounge' : '';
  const t = root.querySelector('.card-title>span');
  if (name && t && t.textContent !== name) t.textContent = name;
  // Leerzustand: noch kein Klatsch (keine Meldungs-Kästen), dann den Weg in den Garten anbieten
  if (klatsch && !root.querySelector('.note') && !root.querySelector('#pdWater')) root.insertAdjacentHTML('beforeend', '<button class="btn ghost" id="pdWater" data-pd="garten">Zum Gurkengarten</button>');
}

// Angemeldet: Rennleitung wählt dich selbst aus, "Wer bist du?" entfällt
const termin = document.getElementById('v-termin');
let geladen = '';
function ich() {
  let name = '';
  try { name = JSON.parse(read())?.name || ''; } catch (e) { /* abgemeldet */ }
  const b = [...termin.querySelectorAll('[data-a="user"]')].find(x => x.dataset.v === name);
  termin.classList.toggle('pd-ich', !!b);
  if (!b) { geladen = ''; return; }
  // Zweiter Fall: die gespeicherten Termine kamen erst nach der Auswahl an, dann einmal neu laden,
  // sonst würde "Speichern" sie überschreiben
  const gespeichert = b.textContent.startsWith('✓') && geladen !== name;
  if (gespeichert) geladen = name;
  if (!b.classList.contains('on') || (gespeichert && !termin.querySelector('.dy.on'))) return b.click();
  termin.querySelectorAll('.card>.sub').forEach(s => {
    const t = s.textContent.replace('2. An welchen', '1. An welchen').replace('3. Uhrzeit', '2. Uhrzeit');
    if (t !== s.textContent) s.textContent = t;
  });
}
new MutationObserver(ich).observe(termin, { childList: true });
window.addEventListener('gc:login', ich);

// Anmelden gibt es nur noch auf der Anmeldeseite: Formulare in Garten und Presse durch einen Knopf ersetzen
for (const id of ['gardenModule', 'pressModule']) {
  const root = document.getElementById(id);
  new MutationObserver(() => {
    const form = root.querySelector('#gardenName, #pressName')?.parentElement;
    if (form) form.innerHTML = '<button class="btn pd-anmelden">Anmelden</button>';
  }).observe(root, { childList: true, subtree: true });
  root.addEventListener('click', e => { if (e.target.closest('.pd-anmelden')) window.dispatchEvent(new Event('pd:anmelden')); });
}
