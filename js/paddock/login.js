// Anmeldeseite. Speichert wie Garten und Presse unter 'pressLogin'; den PIN prüft der Worker bei der ersten Aktion.
import { roster, ich } from './hud.js?v=13';
function zeigen() {
  if (document.getElementById('pdLogin')) return;
  const d = document.createElement('div');
  d.id = 'pdLogin';
  d.innerHTML = `<div><img src="bilder/allgemein/logo.png" alt=""><h2>Willkommen im Paddock</h2><select id="pdName">${roster.filter(x => x.human).map(x => `<option>${x.human}</option>`).join('')}</select><input id="pdPin" type="password" inputmode="numeric" placeholder="Passwort (PIN)"><button class="btn" id="pdOk">Anmelden</button><button class="btn ghost" id="pdGast">Nur zuschauen</button></div>`;
  d.onclick = e => {
    if (e.target.id === 'pdOk') {
      const pin = d.querySelector('#pdPin').value.trim();
      if (!pin) return d.querySelector('#pdPin').focus();
      localStorage.setItem('pressLogin', JSON.stringify({ name: d.querySelector('#pdName').value, pin }));
    } else if (e.target.id === 'pdGast') sessionStorage.setItem('pdGast', '1');
    else return;
    d.remove();
  };
  document.body.appendChild(d);
}
window.addEventListener('pd:anmelden', zeigen);
// kurz warten, damit die Fahrerliste aus Firebase da ist
setTimeout(() => { if (!ich() && !sessionStorage.getItem('pdGast')) zeigen(); }, 900);
