// Zeitung im News-Tab: Titelstory mit KI-Bild in der Mitte, außen kleine News und der Klatsch des Tages.
// Nur lesen. press-module.js ruft window.gcZeitung auf, falls es die Funktion gibt (index.html hat sie nicht).
import { ref, onValue } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import { db } from './hud.js?v=13';
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const heute = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
const tag = (d, o) => new Date(d).toLocaleDateString('de-DE', o);
let klatsch = [];
const klatschHtml = () => '<h4>Klatsch &amp; Tratsch</h4>' + (klatsch.length
  ? klatsch.map(x => `<p>${esc(x)}</p>`).join('')
  : '<p><i>Noch kein Klatsch. Er wird beim ersten Gießen des Tages gedruckt.</i></p><button class="mini" data-pd="garten">Zum Gurkengarten</button>');
onValue(ref(db, `press/daily/${heute}/gossip`), s => {
  klatsch = s.val()?.items || [];
  const el = document.getElementById('pdKlatsch');
  if (el) el.innerHTML = klatschHtml();
});
const klein = n => `<details class="pn pd-meldung" data-k="n${esc(n.id)}"><summary><b>${esc(n.title)}</b><span>${tag(n.ts, { day: '2-digit', month: '2-digit' })}</span></summary><p>${esc(n.text)}</p></details>`;

window.gcZeitung = (news, cover, worker) => {
  // Bild und Text gehören zusammen: die Titelstory ist die Meldung, zu der das Bild erzeugt wurde
  const bild = cover && /^(\/|https:)/.test(cover.imageUrl || '') && (cover.imageUrl.startsWith('/') ? worker + cover.imageUrl : cover.imageUrl.startsWith(worker) && cover.imageUrl);
  const top = bild ? news.find(n => n.id === cover.newsId) : news[0];
  const rest = news.filter(n => n !== top).slice(0, 10);
  const titel = bild ? cover.headline : top?.title;
  // Reihenfolge = Reihenfolge am Handy; am Desktop ordnet das CSS-Grid sie in drei Spalten
  const teaser = rest.slice(0, 2), alt = rest.slice(2);
  const breit = matchMedia('(min-width:900px)').matches;
  return `<div class="pd-zeitung">
    <header><h2>Der Gurken-Kurier</h2><div>${tag(Date.now(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div></header>
    <article>${bild ? `<img src="${esc(bild)}" alt="" onerror="this.remove()">` : ''}
      <h3>${esc(titel || 'Heute noch keine Meldung')}</h3>${bild && cover.date !== heute ? `<small>Titelstory vom ${tag(cover.date + 'T12:00', { day: '2-digit', month: '2-digit' })}</small>` : ''}
      <p>${esc(top?.text || '')}</p></article>
    <section class="pd-klatsch" id="pdKlatsch">${klatschHtml()}</section>
    ${teaser.length ? `<div class="pd-teaser">${teaser.map(n => `<div><b>${esc(n.title)}</b><span>${tag(n.ts, { day: '2-digit', month: '2-digit' })}</span><p>${esc(n.text)}</p></div>`).join('')}</div>` : ''}
    ${alt.length ? `<details class="pn pd-archiv" data-k="archiv"${breit ? ' open' : ''}><summary>Ältere Meldungen (${alt.length})</summary>${alt.map(klein).join('')}</details>` : ''}
  </div>`;
};
