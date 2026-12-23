// PaddockMap: ein Knopf je Station. Breit = Hotspot auf dem Bild, schmal = Karte mit Bildausschnitt (CSS).
import { STATIONS, MAP, icon } from './stations.js';
export function karte(el) {
  const [W, H] = MAP.size;
  el.style.setProperty('--map', `url("${new URL(MAP.src, document.baseURI)}")`);
  el.innerHTML = STATIONS.slice(1).map(s => {
    const [l, t, w, h] = s.box;
    return `<button data-pd="${s.id}" style="--l:${l}%;--t:${t}%;--w:${w}%;--h:${h}%"><svg class="pd-crop" viewBox="${l * W / 100} ${t * H / 100} ${w * W / 100} ${h * H / 100}" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><image href="${MAP.src}" width="${W}" height="${H}"/></svg><span>${icon(s)}${s.label}</span></button>`;
  }).join('');
}
