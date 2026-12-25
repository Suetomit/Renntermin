// Nur-Lesen-Modus: Die Beta nutzt die echten Daten. Solange "Echt-Modus" aus ist, wird Schreiben gesperrt.
import { WORKER_URL } from '../config.js';
import { get } from './settings.js?v=13';
const TEXT = 'Nur-Lesen-Modus: oben im HUD auf Echt-Modus schalten.';
// Diese Worker-Aufrufe zeigen nur an oder bereiten Tagesdaten vor
const READ = ['status', 'prepare'];
const realFetch = window.fetch.bind(window);
window.fetch = (url, init) => {
  if (!get('echtModus') && String(url).startsWith(WORKER_URL) && init && init.method === 'POST') {
    let b = {};
    try { b = JSON.parse(init.body); } catch (e) { /* leer */ }
    if (!(READ.includes(b.action) || b.prepare)) return Promise.resolve(new Response(JSON.stringify({ error: TEXT }), { status: 403 }));
  }
  return realFetch(url, init);
};
// Termine schreibt main.js direkt nach Firebase, deshalb hier die Knöpfe abfangen
window.addEventListener('click', e => {
  const t = e.target.closest('[data-a="save"],[data-a="decline"],[data-a="copy"]');
  if (!t || get('echtModus')) return;
  e.stopPropagation();
  document.getElementById('pdToast')?.remove();
  const d = document.createElement('div'); d.id = 'pdToast'; d.textContent = TEXT;
  document.body.appendChild(d); setTimeout(() => d.remove(), 3000);
}, true);
