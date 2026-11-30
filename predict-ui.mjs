// Gurkensöhne Cup - F1-Predict Oberfläche (Tab im Gurkengarten). Rechnet nichts selbst, alles kommt vom Worker.
// Aufbau wie beim offiziellen F1 Predict: eine Frage pro Karte, Fortschrittspunkte, 2X-Chip pro Frage,
// Fahrerkarten mit Foto, Podium mit drei Plätzen, Duell mit VS, Schieberegler für Zahlen.
// Fahrer-, Teamlisten und das Podium-Auswahlfeld sind nach Punkten sortiert: wenige Punkte oben, viele unten.
const fmtCd = ms => { if (ms <= 0) return '0 Sek'; const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return `${d ? d + 'T ' : ''}${d || h ? h + 'Std ' : ''}${m}Min ${String(s % 60).padStart(2, '0')}Sek`; };
const fmtDt = ts => new Date(ts).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const TC = { 'Ferrari': '#e8002d', 'McLaren': '#ff8000', 'Red Bull': '#3671c6', 'Mercedes-AMG Petronas': '#27f4d2', 'Aston Martin': '#358c75', 'Alpine': '#ff87bc', 'Williams': '#64c4ff', 'Visa Cash App RB': '#6692ff', 'Kick Sauber': '#52e252', 'Haas': '#b6babd' };
const HC = { mercedes: '#27f4d2', ferrari: '#e8002d', mclaren: '#ff8000', redbull: '#3671c6', racingbulls: '#6692ff', alpine: '#ff87bc', williams: '#64c4ff', astonmartin: '#358c75', haas: '#b6babd', kicksauber: '#52e252' };
const HELM_KEYS = [['mercedes', 'mercedes'], ['ferrari', 'ferrari'], ['mclaren', 'mclaren'], ['red bull', 'redbull'], ['racing bulls', 'racingbulls'], ['visa', 'racingbulls'], ['alpine', 'alpine'], ['williams', 'williams'], ['aston', 'astonmartin'], ['haas', 'haas'], ['audi', 'kicksauber'], ['sauber', 'kicksauber']];
const DESC = { q1: 'Punkte gibt es, wenn dein Tipp in den Top 3 landet. Triffst du die exakte Position, zählen sie doppelt.' };
const qnum = id => +String(id).slice(1);

if (!document.getElementById('pr-style')) {
  const st = document.createElement('style'); st.id = 'pr-style';
  st.textContent = `
.pr-q{font:800 3rem/1 var(--hd);color:var(--y)}
.pr-title{font-weight:800;font-size:1.05rem;margin:6px 0 2px}
.pr-desc{font-size:.78rem;color:var(--m);margin-bottom:10px}
.pr-face{position:relative;aspect-ratio:3/4;border-radius:10px;overflow:hidden;background:linear-gradient(160deg,var(--c,#3a4a40),#0e1a14 95%);display:flex;flex-direction:column;justify-content:flex-end}
.pr-face img{position:absolute;left:0;top:0;width:100%;height:84%;object-fit:contain;object-position:center bottom}
.pr-ini{position:absolute;top:28%;left:0;right:0;text-align:center;font:800 1.5rem var(--hd);opacity:.45}
.pr-fn{position:relative;background:rgba(0,0,0,.6);font-size:.66rem;font-weight:800;text-align:center;padding:3px 2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pr-opt{position:relative;background:none;border:2px solid transparent;border-radius:12px;padding:3px;cursor:pointer;color:var(--tx);text-align:center;font:inherit}
.pr-opt.sel{border-color:var(--y)}.pr-opt.ok{border-color:#5ee08a}.pr-opt.used{opacity:.4}.pr-opt:disabled{cursor:default}
.pr-pill{display:inline-block;background:var(--bg);border-radius:10px;padding:2px 9px;font-size:.72rem;font-weight:700;margin-top:4px}
.pr-chk{position:absolute;top:8px;right:8px;width:20px;height:20px;border-radius:50%;background:var(--y);color:#1a1400;font-size:.8rem;font-weight:800;display:none;align-items:center;justify-content:center;z-index:2}
.pr-opt.sel .pr-chk{display:flex}
.pr-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.pr-podium{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;align-items:start;text-align:center}
.pr-podium>div:nth-child(1),.pr-podium>div:nth-child(3){margin-top:28px}
.pr-slot{position:relative}
.pr-edit{position:absolute;left:50%;bottom:-14px;transform:translateX(-50%);width:30px;height:30px;border-radius:50%;border:0;background:#fff;color:#111;cursor:pointer;z-index:2;font-size:.9rem}
.pr-place{font:800 1.4rem var(--hd);margin-top:20px}
.pr-empty{aspect-ratio:3/4;border-radius:10px;border:2px dashed var(--line);display:flex;align-items:center;justify-content:center;font:800 2rem var(--hd);color:var(--m)}
.pr-duel{display:grid;grid-template-columns:1fr auto 1fr;gap:8px;align-items:center;text-align:center}
.pr-vs{width:38px;height:38px;border-radius:50%;background:var(--bg);display:flex;align-items:center;justify-content:center;font:800 .8rem var(--hd)}
.pr-row{display:flex;align-items:center;gap:12px;width:100%;background:var(--s3);border:2px solid transparent;border-radius:12px;padding:12px;margin-bottom:8px;color:var(--tx);cursor:pointer;font:inherit;text-align:left}
.pr-row.sel{border-color:var(--y)}.pr-row.ok{border-color:#5ee08a}.pr-row:disabled{cursor:default}
.pr-radio{width:20px;height:20px;border-radius:50%;border:2px solid var(--m);flex:0 0 auto}
.pr-row.sel .pr-radio{border-color:var(--y);background:radial-gradient(var(--y) 45%,transparent 50%)}
.pr-num{font:800 3.4rem var(--hd);text-align:center;background:var(--s3);border-radius:12px;padding:8px}
.pr-sl{display:flex;gap:10px;align-items:center;margin-top:12px}
.pr-range{flex:1;accent-color:var(--y)}
.pr-sl button{width:38px;height:38px;border-radius:50%;border:1px solid var(--line);background:var(--card);color:var(--tx);font-size:1.2rem;cursor:pointer}
.pr-dots{display:flex;gap:11px;align-items:center;margin:16px 0 12px;overflow-x:auto;padding:6px 4px}
.pr-dot{flex:0 0 auto;width:16px;height:16px;border-radius:50%;border:2px solid #e10600;background:transparent;cursor:pointer;padding:0}
.pr-dot.done{background:#e10600}.pr-dot.cur{transform:scale(1.5)}
.pr-dot.chip{width:26px;height:26px;font:800 .58rem var(--hd);color:#fff;background:#555;border-color:#555}
.pr-dot.chip.on{background:#e10600;border-color:#e10600}
.pr-chip{display:inline-flex;align-items:center;gap:8px;border-radius:24px;padding:7px 16px 7px 8px;font-weight:800;border:1px solid var(--line);background:var(--card);color:var(--tx);cursor:pointer;font-size:.85rem}
.pr-chip.on{background:#16140f;border-color:#e10600;color:#fff}
.pr-chip b{background:#e10600;color:#fff;border-radius:50%;width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;font-size:.6rem}
.pr-chip:disabled{opacity:.5;cursor:default}
.pr-nav{display:flex;justify-content:space-between;gap:10px}
.pr-nav button{flex:1;background:var(--s3);border:0;border-radius:24px;padding:11px;color:var(--tx);font-weight:700;cursor:pointer}
.pr-nav button:disabled{opacity:.35;cursor:default}`;
  document.head.appendChild(st);
}

export function createPredict({ S, root, drafts, api, apiQuiet, render, esc }) {
  const P = { data: null, last: 0, fetching: false, skew: 0, view: 'tip', rid: null, loaded: '', a: {}, tx: null, dirty: false, step: 0, slot: null };

  async function refresh(force) {
    if (!S.login || P.fetching) return;
    P.fetching = true; P.last = Date.now();
    const j = await apiQuiet('predict', { action: 'status' });
    P.fetching = false;
    if (j) apply(j, force);
    else render();
  }
  function load(r) { P.a = JSON.parse(JSON.stringify(r.mine.a || {})); P.tx = r.mine.twoXQuestionId; P.loaded = r.id; P.dirty = false; }
  function apply(j, force) {
    P.data = j; P.skew = j.now - Date.now();
    if (!P.rid || !j.races.some(r => r.id === P.rid)) { P.rid = (j.races.find(r => !r.settled && !r.locked) || j.races[0] || {}).id || null; P.step = 0; }
    const r = cur();
    if (r && (P.loaded !== r.id || force || !P.dirty)) { if (P.loaded !== r.id) { P.step = 0; P.slot = null; } load(r); }
    render();
  }
  const cur = () => P.data && P.data.races.find(r => r.id === P.rid);
  const qids = R => Object.keys(R.questions).sort((a, b) => qnum(a) - qnum(b));

  setInterval(() => {
    const el = document.getElementById('prCd'); if (!el) return;
    const left = +el.dataset.t - (Date.now() + P.skew);
    el.textContent = fmtCd(left);
    if (left <= 0 && Date.now() - P.last > 5000) refresh(false);
  }, 1000);

  // ---------------------------------------------------------------- Hilfen
  const optOf = (q, id) => q.options.find(o => o.id === id);
  const lab = (q, id) => { const o = optOf(q, id); return o ? o.label : '?'; };
  const answerText = (q, a) => (a === undefined || a === null ? '–' : q.type === 'podium' ? ['p1', 'p2', 'p3'].map((s, i) => `${i + 1}. ${lab(q, a[s])}`).join(' · ') : lab(q, a));
  const isNum = q => q.options.every(o => /^\d+$/.test(String(o.label).trim()));
  const kindOf = (id, q) => q.type === 'podium' ? 'podium' : isNum(q) ? 'slider' : (id === 'q3' && q.options.length === 2) ? 'duel' : ['q2', 'q5', 'q7'].includes(id) ? 'drivers' : id === 'q6' ? 'teams' : 'list';
  // wenige Punkte oben, viele unten; bei gleichen Punkten alphabetisch
  const byPts = opts => [...opts].sort((a, b) => a.pts - b.pts || String(a.label).localeCompare(String(b.label), 'de'));
  const byNum = opts => [...opts].sort((a, b) => Number(a.label) - Number(b.label));
  const ansOf = (R, id) => (!R.locked && !R.settled ? P.a[id] : R.mine.a[id]);
  const answered = (R, id) => { const a = ansOf(R, id); return R.questions[id].type === 'podium' ? !!(a && a.p1 && a.p2 && a.p3) : a !== undefined && a !== null; };

  function faceOf(label, kind) {
    if (kind === 'team') {
      const n = norm(label), k = (HELM_KEYS.find(([w]) => n.includes(w)) || [])[1];
      return { photo: k ? `helmet_${k}.png` : '', color: k ? HC[k] : '#3a4a40' };
    }
    const n = norm(label), ai = (S.roster || []).filter(d => !d.human && d.name);
    const hit = ai.find(d => norm(d.name).split(/\s+/).pop() === n) || ai.find(d => norm(d.name) === n) || ai.find(d => norm(d.name).includes(n));
    return { photo: (hit && hit.photo) || '', color: (hit && TC[hit.team]) || '#3a4a40' };
  }
  const faceHtml = (label, kind) => {
    const f = faceOf(label, kind);
    return `<div class="pr-face" style="--c:${f.color}">${f.photo ? `<img src="${esc(f.photo)}" alt="" onerror="this.remove()">` : ''}<span class="pr-ini">${esc(String(label).slice(0, 3).toUpperCase())}</span><div class="pr-fn">${esc(label)}</div></div>`;
  };
  const bar = (R, me) => {
    const s = R.summary && R.summary.scores && R.summary.scores[me];
    return s ? `<div class="note gold">Du hast in diesem Rennen <b>${s.total}</b> Punkte geholt${s.twoX ? ` (2X auf ${s.twoX.toUpperCase()})` : ''}.</div>` : '';
  };

  // ---------------------------------------------------------------- eine Frage
  function questionCard(R, id, me) {
    const q = R.questions[id], open = !R.locked && !R.settled, kind = kindOf(id, q), a = ansOf(R, id);
    const res = R.results && R.results[id], correct = res && (res.correct || []);
    const sc = R.summary && R.summary.scores && R.summary.scores[me] && R.summary.scores[me].byQ[id];
    const dis = open ? '' : 'disabled', fk = kind === 'teams' ? 'team' : 'driver';
    let body = '';

    if (kind === 'podium') {
      const pa = a || {}, order = [['p2', '2'], ['p1', '1'], ['p3', '3']], sfx = { 1: 'st', 2: 'nd', 3: 'rd' };
      body = `<div class="pr-podium">${order.map(([s, n]) => {
        const o = pa[s] ? optOf(q, pa[s]) : null;
        return `<div><div class="pr-slot">${o ? faceHtml(o.label, 'driver') : '<div class="pr-empty">?</div>'}${open ? `<button class="pr-edit" data-act="pr_slot" data-slot="${s}" aria-label="Platz ${n} wählen">✎</button>` : ''}</div>
          <div class="pr-place">${n}<span style="font-size:.7rem">${sfx[n]}</span></div><span class="pr-pill">${o ? o.pts + ' Pkt' : '– Pkt'}</span></div>`;
      }).join('')}</div>`;
      if (open && P.slot && P.slot.q === id) {
        const used = Object.entries(pa).filter(([s]) => s !== P.slot.slot).map(([, v]) => v);
        body += `<div style="margin-top:18px;font-size:.8rem;color:var(--m);">Wähle Platz ${P.slot.slot.slice(1)} (wenige Punkte oben, viele unten):</div><div class="pr-grid" style="margin-top:8px;">${byPts(q.options).map(o =>
          `<button class="pr-opt ${pa[P.slot.slot] === o.id ? 'sel' : ''} ${used.includes(o.id) ? 'used' : ''}" data-act="pr_setslot" data-o="${esc(o.id)}"><span class="pr-chk">✓</span>${faceHtml(o.label, 'driver')}<span class="pr-pill">${o.pts} Pkt</span></button>`).join('')}</div>`;
      }
      if (!open && res && !res.void) body += `<div style="font-size:.8rem;color:var(--m);margin-top:10px;text-align:center;">Ergebnis: ${esc(answerText(q, res))}</div>`;
    } else if (kind === 'duel') {
      const [x, y] = q.options;
      const b = o => `<button class="pr-opt ${a === o.id ? 'sel' : ''} ${correct && correct.includes(o.id) ? 'ok' : ''}" ${dis} data-act="pr_pick" data-q="${id}" data-o="${esc(o.id)}"><span class="pr-chk">✓</span>${faceHtml(o.label, 'driver')}<span class="pr-pill">${o.pts} Pkt</span></button>`;
      body = `<div class="pr-duel">${b(x)}<div class="pr-vs">VS</div>${b(y)}</div>`;
    } else if (kind === 'drivers' || kind === 'teams') {
      body = `<div class="pr-grid">${byPts(q.options).map(o =>
        `<button class="pr-opt ${a === o.id ? 'sel' : ''} ${correct && correct.includes(o.id) ? 'ok' : ''}" ${dis} data-act="pr_pick" data-q="${id}" data-o="${esc(o.id)}"><span class="pr-chk">✓</span>${faceHtml(o.label, fk)}<span class="pr-pill">${o.pts} Pkt</span></button>`).join('')}</div>`;
    } else if (kind === 'slider') {
      const opts = byNum(q.options), i = Math.max(0, opts.findIndex(o => o.id === a)), o = a !== undefined && a !== null ? opts[i] : null;
      body = `<div class="pr-num" id="prVal">${o ? esc(o.label) : '–'}</div><div style="text-align:center;"><span class="pr-pill" id="prPts">${o ? o.pts + ' Pkt' : 'noch kein Tipp'}</span></div>
        ${open ? `<div class="pr-sl"><button data-act="pr_step" data-q="${id}" data-d="-1" aria-label="weniger">−</button><input class="pr-range" type="range" min="0" max="${opts.length - 1}" value="${o ? i : Math.floor(opts.length / 2)}" data-prs="${id}"><button data-act="pr_step" data-q="${id}" data-d="1" aria-label="mehr">+</button></div>` : ''}
        ${!open && correct && correct.length ? `<div style="font-size:.8rem;color:#5ee08a;text-align:center;margin-top:8px;">Richtig: ${esc(correct.map(c => lab(q, c)).join(', '))}</div>` : ''}`;
    } else {
      body = q.options.map(o => `<button class="pr-row ${a === o.id ? 'sel' : ''} ${correct && correct.includes(o.id) ? 'ok' : ''}" ${dis} data-act="pr_pick" data-q="${id}" data-o="${esc(o.id)}"><span class="pr-radio"></span><b style="flex:1;">${esc(o.label)}</b><span class="pr-pill" style="margin:0;">${o.pts} Pkt</span></button>`).join('');
    }

    const chipOn = P.tx === id;
    return `<div class="slot-card" style="margin-top:0;">
      <div class="pr-q">Q${qnum(id)}</div><div class="pr-title">${esc(q.title)}</div><div class="pr-desc">${esc(DESC[id] || '')}</div>${body}
      ${res && res.void ? '<div class="note" style="margin-top:10px;">Frage annulliert, keine Punkte.</div>' : ''}
      ${sc ? `<div style="margin-top:10px;font-size:.85rem;color:${sc.pts ? 'var(--ok)' : 'var(--m)'};">${sc.pts ? '+' + sc.pts + ' Punkte' : '0 Punkte'}${sc.x2 ? ' (2X)' : ''}${sc.exact ? ` · ${sc.exact}× exakte Position` : ''}</div>` : ''}
      <div style="text-align:center;margin-top:16px;"><button class="pr-chip ${chipOn ? 'on' : ''}" ${open ? '' : 'disabled'} data-act="pr_tx" data-q="${id}"><b>2X</b>${chipOn ? 'Chip aktiviert ✕' : 'Chip einsetzen'}</button></div></div>`;
  }

  // ---------------------------------------------------------------- Rennen
  function raceHtml(R, D, me) {
    const open = !R.locked && !R.settled, ids = qids(R), step = Math.min(P.step, ids.length - 1), id = ids[step];
    const state = R.settled ? '<div class="note gold">Ausgewertet, die Punkte sind gutgeschrieben.</div>'
      : R.locked ? '<div class="note">Abgabeschluss vorbei, Tipps und 2X-Chip sind fest. Die Auswertung kommt nach dem Rennen.</div>'
      : `<div style="text-align:center;font-size:.85rem;margin:6px 0;">Abgabeschluss in <b id="prCd" data-t="${R.meta.lockAt}" style="color:var(--y);"></b><div style="font-size:.7rem;color:var(--m);">${esc(fmtDt(R.meta.lockAt))} Uhr</div></div>`;
    const dots = `<div class="pr-dots"><button class="pr-dot chip ${P.tx ? 'on' : ''}" data-act="pr_go" data-i="chip" aria-label="2X-Chip">2X</button>${ids.map((q, i) => `<button class="pr-dot ${i === step ? 'cur' : ''} ${answered(R, q) ? 'done' : ''}" data-act="pr_go" data-i="${i}" aria-label="Frage ${i + 1}"></button>`).join('')}</div>`;
    const others = R.picks ? `<details class="pn" style="margin-top:12px;"><summary>Tipps der Liga (${Object.keys(R.picks).length} Spieler)</summary>${Object.entries(R.picks).map(([n, pk]) => {
      const s = R.summary && R.summary.scores && R.summary.scores[n];
      return `<details class="pn" style="margin-top:6px;"><summary><b>${esc(n)}</b>${s ? ` · ${s.total} Pkt` : ''}${pk.twoXQuestionId ? ` · 2X auf ${esc(pk.twoXQuestionId.toUpperCase())}` : ''}</summary>${ids.map(q => `<div style="font-size:.78rem;margin-top:4px;"><b>${q.toUpperCase()}</b> ${esc(answerText(R.questions[q], pk.a[q]))}${s && s.byQ[q] ? ` <span style="color:var(--y);">(${s.byQ[q].pts})</span>` : ''}</div>`).join('')}</details>`;
    }).join('')}</details>` : '';
    return `<div style="font-weight:800;font-size:1.05rem;">${esc(R.meta.title)}</div>${state}${bar(R, me)}
      ${open && !P.tx ? '<div style="font-size:.75rem;color:#ff5555;margin:4px 0;"><b>Noch kein 2X-Chip gesetzt.</b> Er verdoppelt die Punkte einer einzigen Frage.</div>' : ''}
      ${questionCard(R, id, me)}${dots}
      <div class="pr-nav"><button data-act="pr_prev" ${step === 0 ? 'disabled' : ''}>← Zurück</button><button data-act="pr_next" ${step >= ids.length - 1 ? 'disabled' : ''}>Weiter →</button></div>
      ${open ? `<button class="btn" ${S.pending ? 'disabled' : ''} data-act="pr_save">${S.pending === 'predict' ? '...' : P.dirty ? 'Tipps speichern' : 'Gespeichert ✓ (Änderungen speichern)'}</button>` : ''}${others}`;
  }

  function boardHtml(D) {
    const rows = Object.entries(D.board || {}).map(([n, v]) => ({ n, t: v.total || 0, k: Object.keys(v.races || {}).length })).sort((a, b) => b.t - a.t);
    return rows.length ? `<div style="font-size:.75rem;color:var(--m);margin-bottom:6px;">Predict-Rangliste Formel-1-Saison ${D.season}</div>` + rows.map((r, i) => `<div style="display:flex;gap:10px;padding:7px 0;border-bottom:1px solid var(--line);font-size:.88rem;"><b style="width:24px;">${i + 1}</b><span style="flex:1;${S.login.name === r.n ? 'color:var(--y);font-weight:800;' : ''}">${esc(r.n)}</span><span style="color:var(--m);">${r.k} Rennen</span><b>${r.t}</b></div>`).join('')
      : '<div style="color:var(--m);font-size:.85rem;">Noch kein Rennen ausgewertet.</div>';
  }

  function html() {
    if (!S.login) return '<div style="color:var(--m);font-size:.85rem;">Melde dich an, um beim F1-Predict mitzuspielen.</div>';
    if (!P.fetching && Date.now() - P.last > 60000) setTimeout(() => refresh(false), 0);
    const D = P.data; if (!D) return '<div style="color:var(--m);font-size:.85rem;">Das Predict wird geladen ...</div>';
    const R = cur(), tabs = [['tip', '🔮 Tippen'], ['board', '🏆 Rangliste']];
    const body = P.view === 'board' ? boardHtml(D)
      : (D.races.length > 1 ? `<div class="tabs" style="flex-wrap:nowrap;overflow-x:auto;margin-bottom:10px;">${D.races.map(r => `<button class="tab-btn ${r.id === P.rid ? 'active' : ''}" data-act="pr_race" data-id="${r.id}">${esc(r.meta.title)}</button>`).join('')}</div>` : '')
        + (R ? raceHtml(R, D, S.login.name) : '<div style="color:var(--m);font-size:.85rem;">Für den nächsten Grand Prix wurden noch keine Fragen angelegt.</div>');
    return `<div class="tabs" style="margin-bottom:10px;">${tabs.map(([k, l]) => `<button class="tab-btn ${P.view === k ? 'active' : ''}" data-act="pr_view" data-v="${k}">${l}</button>`).join('')}</div>${body}
      <div style="font-size:.68rem;color:var(--m2);margin-top:10px;">Nur zum Spaß mit Gurkenpunkten, kein Einsatz nötig.</div>`;
  }

  // Schieberegler: Wert direkt im DOM aktualisieren, ohne Neuzeichnen (sonst bricht das Ziehen ab)
  function setSlider(id, idx) {
    const R = cur(); if (!R || R.locked || R.settled) return;
    const opts = byNum(R.questions[id].options), o = opts[Math.max(0, Math.min(opts.length - 1, idx))]; if (!o) return;
    P.a[id] = o.id; P.dirty = true;
    const v = document.getElementById('prVal'), p = document.getElementById('prPts');
    if (v) v.textContent = o.label; if (p) p.textContent = o.pts + ' Pkt';
  }
  root.addEventListener('input', e => { const id = e.target.dataset && e.target.dataset.prs; if (id) setSlider(id, +e.target.value); });
  root.addEventListener('change', e => { if (e.target.dataset && e.target.dataset.prs) render(); }); // Punkte-Anzeige und Fortschrittspunkte nachziehen

  // ---------------------------------------------------------------- Aktionen
  async function act(a, d) {
    const R = cur(), open = R && !R.locked && !R.settled;
    if (a === 'pr_view') { P.view = d.v; S.msg = ''; return render(); }
    if (a === 'pr_race') { P.rid = d.id; P.step = 0; P.slot = null; const r = cur(); if (r) load(r); return render(); }
    if (a === 'pr_go' && R) { const ids = qids(R); if (d.i === 'chip') { const k = ids.indexOf(P.tx); if (k >= 0) P.step = k; } else P.step = +d.i; P.slot = null; return render(); }
    if (a === 'pr_prev') { P.step = Math.max(0, P.step - 1); P.slot = null; return render(); }
    if (a === 'pr_next' && R) { P.step = Math.min(qids(R).length - 1, P.step + 1); P.slot = null; return render(); }
    if (a === 'pr_pick') { if (open) { P.a[d.q] = P.a[d.q] === d.o ? undefined : d.o; if (P.a[d.q] === undefined) delete P.a[d.q]; P.dirty = true; } return render(); }
    if (a === 'pr_tx') { if (open) { P.tx = P.tx === d.q ? null : d.q; P.dirty = true; } return render(); }
    if (a === 'pr_slot' && R) { const id = qids(R)[Math.min(P.step, qids(R).length - 1)]; P.slot = P.slot && P.slot.slot === d.slot ? null : { q: id, slot: d.slot }; return render(); }
    if (a === 'pr_setslot' && R && open && P.slot) {
      const cp = { ...(P.a[P.slot.q] || {}) };
      for (const s of ['p1', 'p2', 'p3']) if (s !== P.slot.slot && cp[s] === d.o) delete cp[s]; // Fahrer steht schon woanders: dort entfernen
      cp[P.slot.slot] = d.o; P.a[P.slot.q] = cp; P.slot = null; P.dirty = true; return render();
    }
    if (a === 'pr_step' && R) {
      const opts = byNum(R.questions[d.q].options), i = opts.findIndex(o => o.id === P.a[d.q]);
      setSlider(d.q, i < 0 ? Math.floor(opts.length / 2) : i + +d.d); return render();
    }
    if (S.pending) return;
    if (a === 'pr_save' && R) {
      const answers = {};
      for (const q of Object.keys(R.questions)) {
        const was = R.mine.a[q], now = P.a[q];
        if (now === undefined && was !== undefined) answers[q] = null;                     // entfernt
        else if (now !== undefined && JSON.stringify(now) !== JSON.stringify(was)) {
          if (R.questions[q].type === 'podium' && !(now.p1 && now.p2 && now.p3)) { S.msg = `${q.toUpperCase()}: Bitte alle drei Plätze wählen (oder alle leeren).`; return render(); }
          answers[q] = now;
        }
      }
      const j = await api('predict', { action: 'pick', raceId: R.id, answers, twoXQuestionId: P.tx || null });
      if (j) { P.dirty = false; apply(j, true); S.info = 'Tipps gespeichert ✓'; render(); }
    }
  }
  return { html, act };
}
