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
.pr-face{position:relative;aspect-ratio:3/4;border-radius:10px;overflow:hidden;background:#1b2820;display:flex;flex-direction:column;justify-content:flex-end}
.pr-face:after{content:'';position:absolute;right:0;top:0;bottom:0;width:6px;background:var(--c,#3a4a40);z-index:3}
.pr-face img{position:absolute;left:0;top:0;width:100%;height:84%;object-fit:contain;object-position:center bottom}
.pr-ini{display:none;position:absolute;top:28%;left:0;right:0;text-align:center;font:800 1.5rem var(--hd);opacity:.45}
.pr-face:not(.has) .pr-ini,.pr-face.noimg .pr-ini{display:block}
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
.pr-nav button:disabled{opacity:.35;cursor:default}
.pr-av{position:relative;display:inline-flex;width:44px;height:44px;border-radius:50%;overflow:hidden;background:#243229;align-items:center;justify-content:center;flex:0 0 auto}
.pr-av.big{width:76px;height:76px}
.pr-av img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center top}
.pr-av i{display:none;font:800 .7rem var(--hd);font-style:normal;opacity:.6}
.pr-av:not(.has) i,.pr-av.noimg i{display:block}
.pr-lr{display:flex;align-items:center;gap:12px;width:100%;background:#000;border:1px solid #2a3040;border-radius:14px;padding:10px 12px;margin-bottom:8px;cursor:pointer;box-shadow:inset -6px 0 0 var(--c,#3a4a40);color:var(--tx);font:inherit;text-align:left}
.pr-lr.ok{border-color:#5ee08a}.pr-lr.static{cursor:default}
.pr-ln{flex:1;min-width:0;line-height:1.2}.pr-ln small{display:block;color:var(--m);font-size:.78rem}
.pr-lp{font-weight:800;font-size:.9rem;white-space:nowrap}
.pr-lb{width:34px;height:34px;border-radius:50%;background:#f1ece6;color:#111;display:flex;align-items:center;justify-content:center;font-weight:800;flex:0 0 auto}
#predictSheet{position:fixed;inset:0;z-index:70;background:#0b0d14;display:none;flex-direction:column;overscroll-behavior:contain}
#predictSheet.on{display:flex}
.pr-sh-h{display:flex;justify-content:space-between;align-items:center;padding:calc(14px + env(safe-area-inset-top)) 18px 14px;font:800 1.15rem var(--hd);background:#12151f}
.pr-sh-h button{background:none;border:0;color:#fff;font-size:1.6rem;cursor:pointer}
.pr-pv-row{display:flex;justify-content:space-around;padding:16px 8px 12px;background:#000}
.pr-pv{position:relative;text-align:center;width:90px}
.pr-pv .pr-av{background:#243229}
.pr-pv .pr-x{position:absolute;left:50%;top:56px;transform:translateX(-50%);width:28px;height:28px;border-radius:50%;border:0;background:#f1ece6;color:#111;font-weight:800;cursor:pointer}
.pr-pv .pr-pl{display:block;margin-top:16px;font:800 1.2rem var(--hd)}
.pr-pv .pr-empty{width:76px;height:76px;aspect-ratio:auto;border-radius:50%;margin:0 auto;font-size:1.2rem}
.pr-sh-th{display:flex;justify-content:space-between;margin:10px 14px 0;padding:10px 18px;border-radius:24px;background:#3a3d48;font-weight:700;font-size:.85rem}
.pr-sl-list{flex:1;overflow-y:auto;padding:10px 14px;-webkit-overflow-scrolling:touch}
.pr-sl-list .pr-lr.on{border-color:#fff4}.pr-sl-list .pr-lr:not(.on){opacity:.6}.pr-sl-list .pr-lr.off{opacity:.3;cursor:default}
.pr-sl-list .pr-lr:not(.on) .pr-lb{background:#1b2030;color:#aaa}
.pr-sh-f{padding:12px 18px calc(12px + env(safe-area-inset-bottom));background:#12151f}
.pr-sh-f .btn{background:#e10600;color:#fff;border-radius:24px;margin-top:0}
.pr-sh-f .ghost{background:none;border:0;color:#fff;margin-top:6px}`;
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
      return { photo: k ? `helmet_${k}.png` : '', color: k ? HC[k] : '#3a4a40', full: label, team: '' };
    }
    const n = norm(label), ai = (S.roster || []).filter(d => !d.human && d.name);
    const hit = ai.find(d => norm(d.name).split(/\s+/).pop() === n) || ai.find(d => norm(d.name) === n) || ai.find(d => norm(d.name).includes(n));
    return { photo: (hit && hit.photo) || '', color: (hit && TC[hit.team]) || '#3a4a40', full: (hit && hit.name) || '', team: (hit && hit.team) || '' };
  }
  const imgTag = photo => `<img src="${esc(photo)}" alt="" onerror="this.parentNode.classList.add('noimg');this.remove()">`;
  const ini = label => esc(String(label).slice(0, 3).toUpperCase());
  const avatar = (label, kind, big) => { const f = faceOf(label, kind); return `<span class="pr-av ${big ? 'big' : ''} ${f.photo ? 'has' : ''}">${f.photo ? imgTag(f.photo) : ''}<i>${ini(label)}</i></span>`; };
  const nameHtml = (label, kind) => { const f = faceOf(label, kind); if (kind === 'team' || !f.full) return `<b>${esc(kind === 'team' ? label : String(label).toUpperCase())}</b>`; const w = f.full.split(/\s+/), last = w.pop(); return `${esc(w.join(' '))} <b>${esc(last.toUpperCase())}</b>`; };
  // eine Zeile wie im offiziellen F1 Predict: Foto, Name, Team, Punkte
  const rowHtml = (o, kind, attrs, right, cls) => { const f = faceOf(o.label, kind); return `<${attrs.startsWith('data-act') || attrs.startsWith('data-sh') ? 'button' : 'div'} class="pr-lr ${cls || ''}" style="--c:${f.color}" ${attrs}>${avatar(o.label, kind)}<span class="pr-ln">${nameHtml(o.label, kind)}<small>${esc(f.team)}</small></span><span class="pr-lp">${o.pts} pts.</span>${right || ''}</${attrs.startsWith('data-act') || attrs.startsWith('data-sh') ? 'button' : 'div'}>`; };
  const faceHtml = (label, kind) => {
    const f = faceOf(label, kind);
    return `<div class="pr-face ${f.photo ? 'has' : ''}" style="--c:${f.color}">${f.photo ? imgTag(f.photo) : ''}<span class="pr-ini">${ini(label)}</span><div class="pr-fn">${esc(label)}</div></div>`;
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
        return `<div><div class="pr-slot">${o ? faceHtml(o.label, 'driver') : '<div class="pr-empty">?</div>'}${open ? `<button class="pr-edit" data-act="pr_open" data-q="${id}" aria-label="Platz ${n} wählen">✎</button>` : ''}</div>
          <div class="pr-place">${n}<span style="font-size:.7rem">${sfx[n]}</span></div><span class="pr-pill">${o ? o.pts + ' Pkt' : '– Pkt'}</span></div>`;
      }).join('')}</div>`;
      if (!open && res && !res.void) body += `<div style="font-size:.8rem;color:var(--m);margin-top:10px;text-align:center;">Ergebnis: ${esc(answerText(q, res))}</div>`;
    } else if (kind === 'duel') {
      const [x, y] = q.options;
      const b = o => `<button class="pr-opt ${a === o.id ? 'sel' : ''} ${correct && correct.includes(o.id) ? 'ok' : ''}" ${dis} data-act="pr_pick" data-q="${id}" data-o="${esc(o.id)}"><span class="pr-chk">✓</span>${faceHtml(o.label, 'driver')}<span class="pr-pill">${o.pts} Pkt</span></button>`;
      body = `<div class="pr-duel">${b(x)}<div class="pr-vs">VS</div>${b(y)}</div>`;
    } else if (kind === 'drivers' || kind === 'teams') {
      const o = a ? optOf(q, a) : null;
      body = o ? rowHtml(o, fk, open ? `data-act="pr_open" data-q="${id}"` : '', open ? '<span class="pr-lb">✎</span>' : '', (correct && correct.includes(o.id) ? 'ok ' : '') + (open ? '' : 'static'))
        : open ? `<button class="pr-lr" data-act="pr_open" data-q="${id}" style="--c:#3a4a40"><span class="pr-av"><i>+</i></span><span class="pr-ln"><b>${kind === 'teams' ? 'Team' : 'Fahrer'} aus der Liste auswählen</b></span></button>` : '<div style="color:var(--m);font-size:.85rem;">Kein Tipp abgegeben.</div>';
      if (!open && correct && correct.length) body += `<div style="font-size:.8rem;color:#5ee08a;margin-top:6px;">Richtig: ${esc(correct.map(c => lab(q, c)).join(', '))}</div>`;
    } else if (kind === 'slider') {
      const opts = byNum(q.options), i = Math.max(0, opts.findIndex(o => o.id === a)), o = a !== undefined && a !== null ? opts[i] : null;
      body = `<div class="pr-num" id="prVal">${o ? esc(o.label) : '–'}</div><div style="text-align:center;"><span class="pr-pill" id="prPts">${o ? o.pts + ' Pkt' : 'noch kein Tipp'}</span></div>
        ${open ? `<div class="pr-sl"><button data-act="pr_step" data-q="${id}" data-d="-1" aria-label="weniger">−</button><input class="pr-range" type="range" min="0" max="${opts.length - 1}" value="${o ? i : Math.floor(opts.length / 2)}" data-prs="${id}"><button data-act="pr_step" data-q="${id}" data-d="1" aria-label="mehr">+</button></div>` : ''}
        ${!open && correct && correct.length ? `<div style="font-size:.8rem;color:#5ee08a;text-align:center;margin-top:8px;">Richtig: ${esc(correct.map(c => lab(q, c)).join(', '))}</div>` : ''}`;
    } else {
      body = q.options.map(o => `<button class="pr-row ${a === o.id ? 'sel' : ''} ${correct && correct.includes(o.id) ? 'ok' : ''}" ${dis} data-act="pr_pick" data-q="${id}" data-o="${esc(o.id)}"><span class="pr-radio"></span><b style="flex:1;">${esc(o.label)}</b><span class="pr-pill" style="margin:0;">${o.pts} Pkt</span></button>`).join('');
    }

    const chipOn = P.tx === id;
    return `<div class="slot-card" id="prCard" style="margin-top:0;">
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

  // ---------------------------------------------------------------- Auswahlfenster (wie im offiziellen F1 Predict)
  // Eigenes Fenster über der Seite: kein langes Scrollen, die Seite dahinter bleibt an ihrer Stelle.
  const sh = document.createElement('div'); sh.id = 'predictSheet'; document.body.appendChild(sh);
  let SH = null;
  const sfx = { 1: 'st', 2: 'nd', 3: 'rd' };
  function renderSheet() {
    if (!SH) { sh.classList.remove('on'); sh.innerHTML = ''; document.body.style.overflow = ''; return; }
    const R = cur(), q = R.questions[SH.q], pod = SH.kind === 'podium', fk = SH.fk;
    const old = sh.querySelector('.pr-sl-list'), top = old ? old.scrollTop : 0;
    const sel = pod ? ['p1', 'p2', 'p3'].map(x => SH.podium[x]) : [SH.id], full = pod && sel.every(Boolean);
    const pv = pod
      ? ['p1', 'p2', 'p3'].map((s, i) => { const o = SH.podium[s] ? optOf(q, SH.podium[s]) : null; return `<div class="pr-pv">${o ? avatar(o.label, fk, true) : '<div class="pr-empty">' + (i + 1) + '</div>'}${o ? `<button class="pr-x" data-sh="rmslot" data-s="${s}" aria-label="entfernen">✕</button>` : ''}<span class="pr-pl">${i + 1}<small style="font-size:.7rem">${sfx[i + 1]}</small></span></div>`; }).join('')
      : (() => { const o = SH.id ? optOf(q, SH.id) : null; return `<div class="pr-pv">${o ? avatar(o.label, fk, true) : '<div class="pr-empty">?</div>'}${o ? '<button class="pr-x" data-sh="rm" data-o="' + esc(o.id) + '" aria-label="entfernen">✕</button>' : ''}<span class="pr-pl"></span></div>`; })();
    const list = byPts(q.options).map(o => { const on = sel.includes(o.id), off = !on && (full || false);
      return rowHtml(o, fk, `data-sh="${off ? 'none' : 'toggle'}" data-o="${esc(o.id)}"`, `<span class="pr-lb">${on ? '✕' : '＋'}</span>`, (on ? 'on' : '') + (off ? ' off' : '')); }).join('');
    sh.innerHTML = `<div class="pr-sh-h"><span>Aus der Liste auswählen</span><button data-sh="close" aria-label="schließen">✕</button></div>
      <div class="pr-pv-row">${pv}</div>
      <div class="pr-sh-th"><span>${fk === 'team' ? 'Team' : 'Fahrer'}</span><span>Punkte</span></div>
      <div class="pr-sl-list">${list}</div>
      <div class="pr-sh-f">${SH.msg ? `<div style="color:#ff7b6b;font-size:.85rem;text-align:center;margin-bottom:8px;">${esc(SH.msg)}</div>` : ''}<button class="btn" data-sh="save">Auswahl speichern</button><button class="btn ghost" data-sh="clear">Löschen</button></div>`;
    sh.classList.add('on'); document.body.style.overflow = 'hidden';
    const l = sh.querySelector('.pr-sl-list'); if (l) l.scrollTop = top;
  }
  function openSheet(id) {
    const R = cur(); if (!R || R.locked || R.settled || !R.questions[id]) return;
    const q = R.questions[id], kind = kindOf(id, q), pod = kind === 'podium';
    SH = { q: id, kind: pod ? 'podium' : 'single', fk: kind === 'teams' ? 'team' : 'driver', podium: pod ? { ...(P.a[id] || {}) } : null, id: pod ? null : (P.a[id] || null), msg: '' };
    renderSheet();
  }
  sh.addEventListener('click', e => {
    const t = e.target.closest('[data-sh]'); if (!t || !SH) return;
    const a = t.dataset.sh, o = t.dataset.o, R = cur();
    if (a === 'close') { SH = null; return renderSheet(); }
    if (a === 'none') return;
    SH.msg = '';
    if (a === 'toggle') {
      if (SH.kind === 'podium') {
        const hit = ['p1', 'p2', 'p3'].find(s => SH.podium[s] === o);
        if (hit) delete SH.podium[hit]; else { const free = ['p1', 'p2', 'p3'].find(s => !SH.podium[s]); if (free) SH.podium[free] = o; }
      } else SH.id = SH.id === o ? null : o;
    } else if (a === 'rm') SH.id = null;
    else if (a === 'rmslot') delete SH.podium[t.dataset.s];
    else if (a === 'clear') { delete P.a[SH.q]; P.dirty = true; SH = null; renderSheet(); return render(); }
    else if (a === 'save') {
      if (!R || R.locked || R.settled) { SH.msg = 'Der Abgabeschluss ist vorbei.'; return renderSheet(); }
      if (SH.kind === 'podium') {
        const pd = SH.podium;
        if (!(pd.p1 && pd.p2 && pd.p3)) { SH.msg = 'Bitte drei Fahrer wählen.'; return renderSheet(); }
        P.a[SH.q] = { p1: pd.p1, p2: pd.p2, p3: pd.p3 };
      } else if (SH.id) P.a[SH.q] = SH.id; else delete P.a[SH.q];
      P.dirty = true; SH = null; renderSheet(); return render();
    }
    renderSheet();
  });

  // Nach Frage-Wechsel wieder zur Frage hochscrollen (man steht sonst unten bei den Knöpfen)
  const toCard = () => setTimeout(() => { const el = document.getElementById('prCard'); if (el) scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + scrollY - 70), behavior: 'smooth' }); }, 30);

  // ---------------------------------------------------------------- Aktionen
  async function act(a, d) {
    const R = cur(), open = R && !R.locked && !R.settled;
    if (a === 'pr_view') { P.view = d.v; S.msg = ''; return render(); }
    if (a === 'pr_race') { P.rid = d.id; P.step = 0; P.slot = null; const r = cur(); if (r) load(r); return render(); }
    if (a === 'pr_go' && R) { const ids = qids(R); if (d.i === 'chip') { const k = ids.indexOf(P.tx); if (k >= 0) P.step = k; } else P.step = +d.i; render(); return toCard(); }
    if (a === 'pr_open') return openSheet(d.q || (R && qids(R)[Math.min(P.step, qids(R).length - 1)]));
    if (a === 'pr_prev') { P.step = Math.max(0, P.step - 1); render(); return toCard(); }
    if (a === 'pr_next' && R) { P.step = Math.min(qids(R).length - 1, P.step + 1); render(); return toCard(); }
    if (a === 'pr_pick') { if (open) { P.a[d.q] = P.a[d.q] === d.o ? undefined : d.o; if (P.a[d.q] === undefined) delete P.a[d.q]; P.dirty = true; } return render(); }
    if (a === 'pr_tx') { if (open) { P.tx = P.tx === d.q ? null : d.q; P.dirty = true; } return render(); }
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
