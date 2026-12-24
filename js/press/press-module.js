/**
 * Gurkensöhne Cup - Lätti Presse-Modul (läuft neben der index-Seite)
 * Rendert in <div id="pressModule">. Liest direkt aus Firebase (press/...),
 * schreibt NUR über den Cloudflare-Worker (PIN-geprüft, Tageslimits).
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import { getDatabase, ref, onValue, query, limitToLast } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';

// Worker-Adresse und Firebase-Zugang stehen zentral in js/config.js
import { FIREBASE_CONFIG, WORKER_URL } from '../config.js';
// Teamfarben (für den Farbverlauf des Titelblatts, falls noch kein Bild da ist)
import { TC } from '../shared/constants.js';

let DRIVERS = ['Timo', 'Pascale', 'Niklas', 'Tim', 'Marcel', 'Yannis', 'Eric', 'Philipp', 'Vivien', 'Cedric'];
const TONE_ICON = { hitzig: '🔥', cool: '😎', boese: '😈', nett: '😊' };
const TONE_NAME = { hitzig: 'hitzig', cool: 'cool', boese: 'böse', nett: 'nett' };
// Zustände des Interviews (kommen von Lätti aus dem Worker, siehe worker/src/routes/interview.js)
const STATE_NAME = { PRESSURE: 'Nachgehakt', PIVOT: 'Themenwechsel', WRAP: 'Schlusswort' };
const SESSION_MS = 6 * 3600 * 1000; // wie INTERVIEW.SESSION_MS im Worker: danach gilt ein Interview als abgebrochen

// Design des Titelblatts (Bild + Schlagzeile). Steht hier statt in css/site.css, damit das Presse-Modul in sich geschlossen bleibt.
// So funktioniert es: Das Bild enthält KEINEN Text. Die deutsche Schlagzeile ist normaler HTML-Text, der über einem dunklen
// Verlauf (::before) liegt, damit sie auf jedem Bild gut lesbar ist.
const COVER_CSS = `
.pcover{position:relative;aspect-ratio:16/9;min-height:190px;border-radius:14px;overflow:hidden;margin-bottom:14px;
  background:linear-gradient(135deg,var(--cv,#25392d),#0e1a14) center/cover no-repeat;display:flex;align-items:flex-end;border:1px solid var(--line)}
.pcover::before{content:"";position:absolute;inset:0;background:linear-gradient(to top,rgba(8,14,11,.94) 0%,rgba(8,14,11,.72) 34%,rgba(8,14,11,.18) 68%,rgba(8,14,11,0) 100%)}
.pcover .pc-tag{position:absolute;top:10px;left:12px;font:800 .68rem var(--hd);letter-spacing:.08em;text-transform:uppercase;color:#fff;background:rgba(8,14,11,.6);padding:3px 8px;border-radius:6px}
.pcover .pc-txt{position:relative;padding:14px 16px 16px;width:100%}
.pcover h3{font:800 clamp(1.25rem,5.2vw,1.9rem)/1.1 var(--hd);color:#fff;text-shadow:0 2px 10px rgba(0,0,0,.7);margin:0}
.pcover .pc-sub{font-size:.72rem;color:#d5e0d8;margin-top:6px;text-shadow:0 1px 4px rgba(0,0,0,.7)}
.pstate{display:inline-block;font-size:.62rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:var(--y);margin-left:6px}`;
if (!document.getElementById('pressCoverCss')) {
  const st = document.createElement('style'); st.id = 'pressCoverCss'; st.textContent = COVER_CSS; document.head.appendChild(st);
}

const root = document.getElementById('pressModule');
if (root) init();

function init() {
  const app = initializeApp(FIREBASE_CONFIG, 'press');
  const db = getDatabase(app);

  const S = { tab: 'news', login: null, news: [], questions: {}, profiles: {}, chat: [], session: null, cover: null, pending: '', msg: '', info: '' };
  const drafts = {};
  try { S.login = JSON.parse(localStorage.getItem('pressLogin') || 'null'); } catch (e) { S.login = null; }

  const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmtTs = ts => new Date(ts).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const topTone = t => Object.entries(t || {}).sort((a, b) => b[1] - a[1])[0]?.[0];

  // ---------- Firebase-Listener ----------
  onValue(query(ref(db, 'press/news'), limitToLast(20)), s => {
    S.news = Object.entries(s.val() || {}).map(([id, n]) => ({ id, ...n })).sort((a, b) => b.ts - a.ts);
    // Neueste Presse-News an die Breaking-News-Leiste der Hauptseite übergeben (siehe index: generateNewsTicker)
    window.pressNewsTicker = S.news.slice(0, 6).map(n => `📰 ${esc(n.title)}`);
    window.dispatchEvent(new Event('pressNewsUpdated'));
    render();
  });
  // Titelblatt: jüngster Eintrag unter press/cover (Schlüssel = Datum, daher nach Datum sortiert)
  onValue(query(ref(db, 'press/cover'), limitToLast(1)), s => {
    const v = s.val() || {}, k = Object.keys(v)[0];
    S.cover = k ? { date: k, ...v[k] } : null;
    render();
  });
  onValue(ref(db, 'driverRoster'), s => {
    const r = s.val(), list = r ? (Array.isArray(r) ? r : Object.values(r)) : [];
    const names = list.filter(d => d && d.human).map(d => d.human);
    if (names.length) DRIVERS = names;
    render();
  });
  onValue(ref(db, 'press/questions'), s => { S.questions = s.val() || {}; render(); });
  onValue(ref(db, 'press/profiles'), s => { S.profiles = s.val() || {}; render(); });

  let chatUnsub = null, sessUnsub = null;
  function watchChat() {
    if (chatUnsub) { chatUnsub(); chatUnsub = null; }
    if (sessUnsub) { sessUnsub(); sessUnsub = null; }
    S.chat = []; S.session = null;
    if (!S.login) return;
    chatUnsub = onValue(query(ref(db, `press/chats/${S.login.name}`), limitToLast(30)), s => {
      S.chat = Object.values(s.val() || {}).sort((a, b) => a.ts - b.ts);
      render();
    });
    // Stand des laufenden Interviews (schreibt nur der Worker): läuft es noch, ist es beendet, wie viele Runden?
    sessUnsub = onValue(ref(db, `press/session/${S.login.name}`), s => { S.session = s.val(); render(); });
  }
  watchChat();
  // Optional (nur die Paddock-Beta sendet 'gc:login'): Login eines anderen Moduls sofort übernehmen
  window.addEventListener('gc:login', () => {
    let l = null;
    try { l = JSON.parse(localStorage.getItem('pressLogin') || 'null'); } catch (e) { /* abgemeldet */ }
    if (JSON.stringify(l) === JSON.stringify(S.login)) return;
    S.login = l; S.msg = ''; S.info = ''; watchChat(); render();
  });

  // ---------- Worker-Aufruf ----------
  async function api(route, payload) {
    S.msg = ''; S.info = ''; S.pending = route; render();
    try {
      const r = await fetch(`${WORKER_URL}/${route}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ driver: S.login.name, pin: S.login.pin, ...payload }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Fehler ${r.status}`);
      return j;
    } catch (e) {
      S.msg = e.message === 'Failed to fetch' ? 'Worker nicht erreichbar - ist die WORKER_URL in js/config.js gesetzt?' : e.message;
      return null;
    } finally { S.pending = ''; render(); }
  }

  // ---------- Views ----------
  const loginHtml = () => S.login
    ? `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;font-size:0.8rem;color:var(--m);">
         <span>Angemeldet als <strong style="color:var(--y);">${esc(S.login.name)}</strong></span>
         <button class="btn-rm" data-act="logout">abmelden</button></div>`
    : `<div style="margin-bottom:12px;">
         <select id="pressName" class="pin-input">${DRIVERS.map(n => `<option ${drafts.pressName === n ? 'selected' : ''}>${n}</option>`).join('')}</select>
         <input id="pressPin" type="password" class="pin-input" placeholder="Dein persönlicher PIN" value="${esc(drafts.pressPin || '')}">
         <button class="btn" data-act="login">Anmelden</button></div>`;

  const openSet = new Set();

  // Titelblatt der Top-News des Tages: Bild als Hintergrund (ohne Text), deutsche Schlagzeile als HTML darüber.
  // Gezeigt wird nur eine Adresse, die vom eigenen Worker stammt (die Datenbank ist für alle beschreibbar).
  const coverHtml = () => {
    const c = S.cover;
    if (!c || !c.headline || (c.status !== 'done' && c.status !== 'failed')) return '';
    const ok = typeof c.imageUrl === 'string' && (/^\/cover\/\d{4}-\d{2}-\d{2}$/.test(c.imageUrl) || c.imageUrl.startsWith(WORKER_URL + '/cover/'));
    const url = ok ? (c.imageUrl.startsWith('/') ? WORKER_URL + c.imageUrl : c.imageUrl) : '';
    const col = TC[c.team] || '#25392d';
    const dt = new Date(c.date + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
    return `<div class="pcover" style="--cv:${esc(col)};${url ? `background-image:url('${esc(url)}');` : ''}" role="img" aria-label="Titelblatt: ${esc(c.headline)}">
      <span class="pc-tag">Titelblatt · ${esc(dt)}</span>
      <div class="pc-txt"><h3>${esc(c.headline)}</h3><div class="pc-sub">Die Top-Meldung des Tages · Lätti</div></div></div>`;
  };

  const newsHtml = () => window.gcZeitung ? window.gcZeitung(S.news, S.cover, WORKER_URL) // optional: Zeitungs-Layout der Paddock-Beta
    : !S.news.length && !coverHtml()
    ? '<div style="color:var(--m);font-size:0.85rem;">Noch keine News. Schreib eine Story oder beantworte eine Frage von Lätti!</div>'
    : coverHtml() + (!S.news.length ? '' : (() => {
      const [f, ...rest] = S.news;
      return `<div class="slot-card" style="border-left:3px solid var(--y);margin-top:0;"><div style="font-size:0.7rem;color:var(--y);font-weight:800;">Neueste Meldung, ${fmtTs(f.ts)}</div>
        <div style="font-weight:800;font-size:1.05rem;margin:4px 0;">${esc(f.title)}</div><div style="font-size:0.88rem;line-height:1.45;">${esc(f.text)}</div></div>`
        + (rest.length ? `<div style="font-size:0.75rem;color:var(--m);margin:12px 0 4px;">Ältere Meldungen, antippen zum Aufklappen</div>` + rest.map(n => `<details class="pn" data-k="n${n.id}" ${openSet.has('n' + n.id) ? 'open' : ''}><summary><span style="color:var(--m);font-size:0.7rem;">${fmtTs(n.ts)}</span> <strong>${esc(n.title)}</strong></summary><div style="font-size:0.85rem;line-height:1.45;margin-top:6px;">${esc(n.text)}</div></details>`).join('') : '');
    })());

  const toneChip = t => { const k = topTone(t); return k ? `<span style="font-size:0.72rem;background:var(--bg);padding:2px 8px;border-radius:10px;">${TONE_ICON[k]} ${TONE_NAME[k]}</span>` : ''; };

  function fragenHtml() {
    const all = Object.entries(S.questions).map(([id, q]) => ({ id, ...q }));
    const mine = S.login ? all.filter(q => q.driver === S.login.name && q.status === 'offen') : [];
    const done = all.filter(q => S.login && q.driver === S.login.name && q.status === 'beantwortet').sort((a, b) => b.answeredTs - a.answeredTs).slice(0, 12);
    let h = loginHtml();
    if (S.login) {
      h += mine.length ? mine.map(q => `<div class="slot-card" style="border-left:3px solid #27f4d2;">
          <div style="font-size:0.7rem;color:#27f4d2;font-weight:800;">🎙️ LÄTTI FRAGT</div>
          <div style="font-weight:700;margin:4px 0 8px;">${esc(q.question)}</div>
          <textarea id="ans_${q.id}" class="pin-input" rows="3" maxlength="800" placeholder="Deine Antwort ...">${esc(drafts['ans_' + q.id] || '')}</textarea>
          <button class="btn" style="margin-top:0;" data-act="answer" data-id="${q.id}" ${S.pending ? 'disabled' : ''}>${S.pending === 'answer' ? 'Lätti wertet aus ...' : 'Antwort abschicken'}</button></div>`).join('')
        : '<div style="color:var(--m);font-size:0.85rem;margin-bottom:10px;">Keine offene Frage für dich - Lätti meldet sich nach dem nächsten Rennen.</div>';
    }
    if (!S.login) return h + '<div style="color:var(--m);font-size:0.85rem;">Melde dich an, um deine Fragen und Antworten zu sehen. Die Interviews aller Fahrer erscheinen als News.</div>';
    h += `<div style="font-weight:700;margin:12px 0 6px;">📋 Deine bisherigen Antworten</div>`;
    h += done.length ? done.map(q => `<div class="slot-card">
        <div style="font-size:0.7rem;color:var(--m);">${esc(q.driver)} · ${fmtTs(q.answeredTs)} ${toneChip(q.tone)}</div>
        <div style="font-weight:700;margin:3px 0;">„${esc(q.question)}“</div>
        <div style="font-size:0.85rem;">${esc(q.answer)}</div></div>`).join('') : '<div style="color:var(--m);font-size:0.85rem;">Du hast noch keine Frage beantwortet.</div>';
    return h;
  }

  const storyHtml = () => loginHtml() + (S.login ? `
    <div style="font-size:0.8rem;color:var(--m);margin-bottom:8px;">Erzähl Lätti, was passiert ist (Zweikampf, Setup-Geheimnis, Funkspruch ...). Sie macht daraus einen News-Artikel.</div>
    <textarea id="storyText" class="pin-input" rows="5" maxlength="1200" placeholder="Deine Story ...">${esc(drafts.storyText || '')}</textarea>
    <button class="btn" data-act="story" ${S.pending ? 'disabled' : ''}>${S.pending === 'story' ? 'Lätti schreibt ...' : 'Story an die Presse schicken'}</button>` : '');

  // Lätti führt das Interview selbst: Der Fahrer startet es per Knopf (oder schreibt einfach los), Lätti stellt die Fragen.
  // Nach 4-5 Antworten beendet sie es mit einer Schlagzeile; danach erscheint der Knopf für ein neues Interview.
  const sessActive = () => !!(S.session && !S.session.ended && Date.now() - (S.session.lastTs || 0) < SESSION_MS);
  const chatHtml = () => {
    if (!S.login) return loginHtml();
    const active = sessActive(), ended = !!(S.session && S.session.ended);
    const bubbles = S.chat.length ? S.chat.map(m => `<div style="align-self:${m.role === 'user' ? 'flex-end' : 'flex-start'};max-width:85%;background:${m.role === 'user' ? 'rgba(255,215,0,0.12)' : 'var(--s3)'};padding:7px 10px;border-radius:10px;font-size:0.85rem;">
          ${m.role === 'user' ? '' : `<div style="font-size:0.65rem;color:#27f4d2;font-weight:800;">LÄTTI${STATE_NAME[m.state] ? `<span class="pstate">${STATE_NAME[m.state]}</span>` : ''}</div>`}${esc(m.text)}</div>`).join('')
      : '<div style="color:var(--m);font-size:0.85rem;">Lätti führt das Interview. Tippe auf „Interview starten“. (Sie ist eine KI-Figur.)</div>';
    const footer = active
      ? `<div style="font-size:0.72rem;color:var(--m);margin-bottom:6px;">Runde ${Math.min(S.session.turn || 0, 5)} von 5 · Lätti kann daraus eine Schlagzeile machen und anderen Fahrern Fragen stellen (manchmal mit, manchmal ohne deinen Namen). Schreib <strong>privat:</strong> an den Anfang einer Nachricht, dann bleibt sie unter euch.</div>
         <div style="display:flex;gap:8px;">
           <input id="chatIn" class="pin-input" style="margin-bottom:0;" maxlength="500" placeholder="Deine Antwort an Lätti ..." value="${esc(drafts.chatIn || '')}">
           <button class="btn" style="margin-top:0;width:auto;" data-act="chat" ${S.pending ? 'disabled' : ''}>Senden</button>
         </div>`
      : `${ended ? '<div style="font-size:0.8rem;color:var(--m);margin-bottom:6px;">Das Interview ist beendet. Wenn Lätti noch Themen hat, kannst du ein neues starten.</div>' : ''}
         <button class="btn" style="margin-top:0;" data-act="start" ${S.pending ? 'disabled' : ''}>${S.pending === 'chat' ? 'Lätti bereitet vor ...' : ended ? '🎙️ Neues Interview' : '🎙️ Interview starten'}</button>`;
    return loginHtml() + `
    <div id="pressChatBox" style="max-height:320px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;margin-bottom:8px;">
      ${bubbles}
      ${S.pending === 'chat' ? '<div style="font-size:0.8rem;color:var(--m);font-style:italic;">Lätti tippt ...</div>' : ''}
    </div>${footer}`;
  };

  const TRAITS = {
    ehrgeiz: ['🏆', 'Ehrgeiz'], selbstbewusst: ['😏', 'Selbstbewusstsein'], angriff: ['⚔️', 'Angriffslust'], humor: ['😂', 'Humor'],
    teamgeist: ['🤝', 'Teamgeist'], selbstkritik: ['🪞', 'Selbstkritik'], analytisch: ['🧠', 'Analytik'], emotional: ['🔥', 'Leidenschaft'],
  };
  const ARCHETYPE = {
    ehrgeiz: 'Siegertyp', selbstbewusst: 'Alphatier', angriff: 'Angreifer', humor: 'Spaßvogel',
    teamgeist: 'Teamplayer', selbstkritik: 'Perfektionist', analytisch: 'Stratege', emotional: 'Heißsporn',
  };

  // Label relativ zur Liga: zählt, wo jemand im Vergleich zu den anderen heraussticht (z-Score je Charakterzug)
  function leagueLabel(p, all) {
    const pool = all.filter(([, x]) => x && x.scores);
    if (!p.scores || pool.length < 3) return p.label || '-';
    const z = Object.keys(TRAITS).map(k => {
      const v = pool.map(([, x]) => x.scores[k] || 0), m = v.reduce((a, b) => a + b, 0) / v.length;
      const sd = Math.max(Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length), 0.05);
      return [k, ((p.scores[k] || 0) - m) / sd];
    }).sort((a, b) => b[1] - a[1]);
    if (z[0][1] < 0.4) return 'Ausgeglichen';
    return ARCHETYPE[z[0][0]] + (z[1][1] >= 0.8 ? ` & ${ARCHETYPE[z[1][0]]}` : '');
  }

  function profileHtml() {
    const list = Object.entries(S.profiles);
    if (!list.length) return '<div style="color:var(--m);font-size:0.85rem;">Profile entstehen automatisch aus Interviews und Chats mit Lätti.</div>';
    return list.map(([name, p]) => {
      const sc = p.scores;
      return `<details class="pn" data-k="p${esc(name)}" ${openSet.has('p' + name) ? 'open' : ''}>
        <summary style="display:flex;justify-content:space-between;align-items:center;gap:8px;"><strong>${esc(name)}</strong><span style="color:var(--y);font-size:0.8rem;font-weight:700;">${esc(leagueLabel(p, list))}</span></summary>
        ${p.steckbrief ? `<div style="font-size:0.78rem;font-style:italic;color:var(--m);margin:4px 0 6px;">„${esc(p.steckbrief)}“ - Lätti</div>` : ''}
        ${sc ? Object.entries(TRAITS).map(([k, [icon, label]]) => {
          const v = Math.round((sc[k] || 0) * 100);
          return `<div style="display:flex;align-items:center;gap:8px;margin-top:5px;font-size:0.75rem;">
            <span style="width:128px;white-space:nowrap;">${icon} ${label}</span>
            <div style="flex:1;height:6px;background:var(--bg);border-radius:3px;overflow:hidden;"><div style="width:${v}%;height:100%;background:var(--y);"></div></div>
            <span style="width:32px;text-align:right;">${v}%</span></div>`;
        }).join('') : '<div style="font-size:0.75rem;color:var(--m);margin-top:6px;">Das Charakterprofil wird bei der nächsten Antwort oder nach 4 Chat-Nachrichten neu erstellt.</div>'}
        <div style="margin-top:6px;font-size:0.75rem;color:var(--m);">${(p.traits || []).map(esc).join(' · ')} ${p.count ? `· ${p.count} Auswertung(en)` : ''}</div></details>`;
    }).join('') + '<div style="font-size:0.68rem;color:var(--m2);margin-top:6px;">Spaß-Profile, automatisch von einer KI geschätzt - nicht ernst nehmen.</div>';
  }

  function render() {
    // Fokus + Cursorposition merken, damit Firebase-Updates das Tippen nicht unterbrechen
    const ae = document.activeElement;
    const focus = ae && root.contains(ae) && ae.id ? { id: ae.id, start: ae.selectionStart, end: ae.selectionEnd } : null;
    const tabs = [['news', '📰 News'], ['fragen', '❓ Fragen'], ['story', '✍️ Story'], ['chat', '💬 Lätti'], ['profile', '🧬 Profile']];
    const openMine = S.login ? Object.values(S.questions).filter(q => q.driver === S.login.name && q.status === 'offen').length : 0;
    const body = { news: newsHtml, fragen: fragenHtml, story: storyHtml, chat: chatHtml, profile: profileHtml }[S.tab]();
    root.innerHTML = `<div class="card-title"><span>🎙️ Lätti - Presse</span></div>
      <div class="tabs" style="margin-bottom:12px;flex-wrap:nowrap;overflow-x:auto;">${tabs.map(([k, l]) =>
        `<button class="tab-btn ${S.tab === k ? 'active' : ''}" data-act="tab" data-tab="${k}">${l}${k === 'fragen' && openMine ? ` (${openMine})` : ''}</button>`).join('')}</div>
      ${S.msg ? `<div style="color:#ff5555;font-size:0.8rem;margin-bottom:8px;">${esc(S.msg)}</div>` : ''}${S.info ? `<div style="color:#27f4d2;font-size:0.8rem;margin-bottom:8px;">${esc(S.info)}</div>` : ''}${body}`;
    const box = document.getElementById('pressChatBox');
    if (box) box.scrollTop = box.scrollHeight;
    if (focus) {
      const el = document.getElementById(focus.id);
      if (el) { el.focus(); try { el.setSelectionRange(focus.start, focus.end); } catch (e) { /* z.B. <select> */ } }
    }
  }

  // ---------- Events ----------
  root.addEventListener('input', e => { if (e.target.id) drafts[e.target.id] = e.target.value; });
  root.addEventListener('toggle', e => { const d = e.target, k = d.dataset && d.dataset.k; if (k) { if (d.open) openSet.add(k); else openSet.delete(k); } }, true);
  root.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'chatIn') { e.preventDefault(); act('chat'); } });
  root.addEventListener('click', e => {
    const t = e.target.closest('[data-act]');
    if (t) act(t.dataset.act, t.dataset);
  });

  async function act(a, data = {}) {
    if (a === 'tab') { S.tab = data.tab; S.msg = ''; return render(); }
    if (a === 'logout') { S.login = null; localStorage.removeItem('pressLogin'); watchChat(); return render(); }
    if (a === 'login') {
      const name = document.getElementById('pressName')?.value, pin = (document.getElementById('pressPin')?.value || '').trim();
      if (!name || !pin) { S.msg = 'Bitte Namen und PIN angeben.'; return render(); }
      S.login = { name, pin }; localStorage.setItem('pressLogin', JSON.stringify(S.login)); drafts.pressPin = ''; watchChat();
      return render();
    }
    if (!S.login || S.pending) return;
    if (a === 'chat' || a === 'start') {
      const message = a === 'start' ? '' : (drafts.chatIn || '').trim();
      if (a === 'chat' && !message) return;
      drafts.chatIn = '';
      const j = await api('chat', a === 'start' ? { start: true } : { message });
      if (!j) drafts.chatIn = message;
      else {
        const parts = [];
        if (j.news) parts.push(`📰 Interview beendet, Schlagzeile veröffentlicht: „${j.news}“`);
        if (j.gossip) parts.push(`❓ Lätti stellt ${j.gossip} eine Frage dazu (${j.reveal ? 'mit deinem Namen' : 'anonym'}).`);
        if (parts.length) { S.info = parts.join(' '); render(); }
      }
    } else if (a === 'story') {
      const text = (drafts.storyText || '').trim();
      const j = await api('story', { text });
      if (j) { drafts.storyText = ''; S.tab = 'news'; render(); }
    } else if (a === 'answer') {
      const key = 'ans_' + data.id, answer = (drafts[key] || '').trim();
      const j = await api('answer', { questionId: data.id, answer });
      if (j) { delete drafts[key]; render(); }
    }
    // Bei falschem PIN abmelden, damit nicht mit falschen Daten weitergemacht wird
    if (/PIN falsch/.test(S.msg)) { S.login = null; localStorage.removeItem('pressLogin'); watchChat(); render(); }
  }

  render();
}
