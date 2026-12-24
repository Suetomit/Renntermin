// PaddockMap: ein Hotspot je Station auf dem Bild. Am Handy wird die große Karte seitlich gewischt.
import { STATIONS, MAP, icon } from './stations.js?v=10';
export function karte(el) {
  el.style.setProperty('--map', `url("${new URL(MAP.src, document.baseURI)}")`);
  el.innerHTML = '<div class="pd-plan">' + STATIONS.slice(1).map(s => {
    const [l, t, w, h] = s.box;
    return `<button data-pd="${s.id}" style="--l:${l}%;--t:${t}%;--w:${w}%;--h:${h}%"><span><b>${icon(s)}${s.label}</b><small></small></span></button>`;
  }).join('') + '<i class="pd-geh g1"></i><i class="pd-geh g2"></i><i class="pd-geh g3"></i></div>';
  const todo = document.createElement('div');
  todo.id = 'pdTodo';
  el.before(todo);
}
