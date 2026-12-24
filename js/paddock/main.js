// Router der Beta. Er bedient die alten Module nur über deren eigene Knöpfe, ohne sie zu ändern.
import { STATIONS, icon } from './stations.js?v=10';
import './hud.js?v=10';
import { karte } from './map.js?v=10';
import './badges.js?v=10';
import './login.js?v=10';
import { einlauf } from './laetti.js?v=10';
const $ = id => document.getElementById(id);
$('pdBridge').innerHTML = [...new Set(STATIONS.flatMap(s => s.views.map(v => v[1])))].map(v => `<button data-a="go" data-v="${v}"></button>`).join('');
const btn = s => `<button data-pd="${s.id}">${icon(s)}<span>${s.label}</span></button>`;
$('pdNav').innerHTML = STATIONS.map(btn).join('');
karte($('pdMap'));

function show() {
  const [id, i = 0] = location.hash.slice(1).split('/');
  const s = STATIONS.find(x => x.id === id) || STATIONS[0], [, view, tab] = s.views[i] || s.views[0];
  if (s.id === 'presse') einlauf(true);
  document.body.dataset.mode = s.mode;
  document.body.dataset.station = s.id;
  $('pdStage').style.background = s.backdrop || '';
  $('pdBridge').querySelector(`[data-v="${view}"]`).click();
  if (tab) $('gardenModule').querySelector(`[data-act="tab"][data-tab="${tab}"]`)?.click();
  const G = '#gardenModule [data-act=tab]';
  $('pdTabs').textContent = `${G}{display:none}` + (s.tabs || []).map(t => `${G}[data-tab=${t}]{display:inline-block}`).join('');
  $('pdSub').innerHTML = s.views.length > 1 ? s.views.map((v, k) => `<button class="${k === +i ? 'on' : ''}" data-pd="${s.id}/${k}">${v[0]}</button>`).join('') : '';
  document.querySelectorAll('#pdNav button').forEach(b => b.classList.toggle('on', b.dataset.pd === s.id));
  // Handy: Karte beim Betreten auf die Mitte stellen
  if (s.id === 'paddock') requestAnimationFrame(() => { const m = $('pdMap'); m.scrollLeft = (m.scrollWidth - m.clientWidth) / 2; });
}
document.addEventListener('click', e => {
  const p = e.target.closest('[data-pd]');
  if (p) { location.hash = p.dataset.pd; return; }
  // Knöpfe aus main.js ("Go Live", "Ganze Wertung" ...) auf die passende Station umlenken
  const g = e.isTrusted && e.target.closest('[data-a="go"]');
  if (!g) return;
  for (const s of STATIONS) { const k = s.views.findIndex(v => v[1] === g.dataset.v); if (k >= 0) { location.hash = `${s.id}/${k}`; return; } }
}, true);
addEventListener('hashchange', () => { show(); scrollTo(0, 0); });
show();
