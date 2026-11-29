// Gurkensöhne Cup - F1-Predict Oberfläche (Tab im Gurkengarten). Rechnet nichts selbst, alles kommt vom Worker.
// Einbinden in garden-module.js: siehe Hinweise im Chat.
const fmtCd = ms => { if (ms <= 0) return '0 Sek'; const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return `${d ? d + 'T ' : ''}${d || h ? h + 'Std ' : ''}${m}Min ${String(s % 60).padStart(2, '0')}Sek`; };
const fmtDt = ts => new Date(ts).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function createPredict({ S, root, drafts, api, apiQuiet, render, esc }) {
  const P = { data: null, last: 0, fetching: false, skew: 0, view: 'tip', rid: null, loaded: '', a: {}, tx: null, dirty: false };

  async function refresh(force) {
    if (!S.login || P.fetching) return;
    P.fetching = true; P.last = Date.now();
    const j = await apiQuiet('predict', { action: 'status' });
    P.fetching = false;
    if (j) apply(j, force);
    else render();
  }
  function apply(j, force) {
    P.data = j; P.skew = j.now - Date.now();
    if (!P.rid || !j.races.some(r => r.id === P.rid)) P.rid = (j.races.find(r => !r.settled && !r.locked) || j.races[0] || {}).id || null;
    const r = cur();
    if (r && (P.loaded !== r.id || force || !P.dirty)) { P.a = JSON.parse(JSON.stringify(r.mine.a || {})); P.tx = r.mine.twoXQuestionId; P.loaded = r.id; P.dirty = false; }
    render();
  }
  const cur = () => P.data && P.data.races.find(r => r.id === P.rid);

  setInterval(() => {
    const el = document.getElementById('prCd'); if (!el) return;
    const left = +el.dataset.t - (Date.now() + P.skew);
    el.textContent = fmtCd(left);
    if (left <= 0 && Date.now() - P.last > 5000) refresh(false);
  }, 1000);

  // Podium-Selects schreiben direkt in den lokalen Zustand, ohne Neuzeichnen (Fokus bleibt)
  root.addEventListener('change', e => {
    const k = e.target.dataset;
    if (k.prp) { const [q, slot] = k.prp.split(':'); P.a[q] = { ...(P.a[q] || {}), [slot]: e.target.value }; if (!e.target.value) delete P.a[q][slot]; P.dirty = true; }
  });

  const lab = (q, id) => { const o = q.options.find(x => x.id === id); return o ? o.label : '?'; };
  const answerText = (q, a) => (a === undefined || a === null ? '–' : q.type === 'podium' ? ['p1', 'p2', 'p3'].map((s, i) => `${i + 1}. ${lab(q, a[s])}`).join(' · ') : lab(q, a));
  const bar = (R, me) => {
    const s = R.summary && R.summary.scores && R.summary.scores[me];
    return s ? `<div class="note gold">Du hast in diesem Rennen <b>${s.total}</b> Punkte geholt${s.twoX ? ` (2X auf ${s.twoX.toUpperCase()})` : ''}.</div>` : '';
  };

  // ---------------------------------------------------------------- Spieler
  function questionHtml(R, id, me) {
    const q = R.questions[id], open = !R.locked && !R.settled, sc = R.summary && R.summary.scores && R.summary.scores[me] && R.summary.scores[me].byQ[id];
    const res = R.results && R.results[id], correct = res && (res.correct || []);
    const chip = `<button class="mini" style="${P.tx === id ? 'background:#e10600;color:#fff;border-color:#e10600;' : ''}" ${open ? '' : 'disabled'} data-act="pr_tx" data-q="${id}" title="2X-Chip">2X${P.tx === id ? ' ✓' : ''}</button>`;
    let body;
    if (q.type === 'podium') {
      const a = P.a[id] || {};
      body = open
        ? ['p1', 'p2', 'p3'].map((s, i) => `<div style="display:flex;gap:8px;align-items:center;margin-top:6px;"><b style="width:28px;">P${i + 1}</b><select class="pin-input" style="margin:0;" data-prp="${id}:${s}"><option value="">– wählen –</option>${q.options.map(o => `<option value="${esc(o.id)}" ${a[s] === o.id ? 'selected' : ''}>${esc(o.label)} (${o.pts} Pkt)</option>`).join('')}</select></div>`).join('')
        : `<div style="font-size:.85rem;margin-top:6px;">Dein Tipp: ${esc(answerText(q, R.mine.a[id]))}</div>${res && !res.void ? `<div style="font-size:.8rem;color:var(--m);">Ergebnis: ${esc(answerText(q, res))}</div>` : ''}`;
    } else {
      const a = P.a[id];
      body = `<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:6px;margin-top:6px;">${q.options.map(o => {
        const mine = open ? a === o.id : R.mine.a[id] === o.id, ok = correct && correct.includes(o.id);
        return `<button class="btn ghost" style="margin:0;padding:8px;font-size:.82rem;${mine ? 'background:var(--y);color:#1a1400;' : ''}${ok ? 'outline:2px solid #5ee08a;' : ''}" ${open ? '' : 'disabled'} data-act="pr_pick" data-q="${id}" data-o="${esc(o.id)}">${esc(o.label)}<br><span style="font-size:.7rem;opacity:.8;">${o.pts} Pkt</span></button>`;
      }).join('')}</div>`;
    }
    return `<div class="slot-card"><div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;"><div style="font-weight:700;"><span style="color:var(--y);">${id.toUpperCase()}</span> ${esc(q.title)}</div>${chip}</div>${body}
      ${res && res.void ? '<div class="note" style="margin-top:6px;">Frage annulliert, keine Punkte.</div>' : ''}
      ${sc ? `<div style="margin-top:6px;font-size:.8rem;color:${sc.pts ? 'var(--ok)' : 'var(--m)'};">${sc.pts ? '+' + sc.pts + ' Punkte' : '0 Punkte'}${sc.x2 ? ' (2X)' : ''}${sc.exact ? ` · ${sc.exact}× exakte Position` : ''}</div>` : ''}</div>`;
  }

  function raceHtml(R, D, me) {
    const open = !R.locked && !R.settled, filled = Object.keys(P.a).length, total = Object.keys(R.questions).length;
    const state = R.settled ? '<div class="note gold">Ausgewertet, die Punkte sind gutgeschrieben.</div>'
      : R.locked ? '<div class="note">Abgabeschluss vorbei, Tipps und 2X-Chip sind fest. Die Auswertung kommt nach dem Rennen.</div>'
      : `<div style="text-align:center;font-size:.85rem;margin:6px 0;">Abgabeschluss in <b id="prCd" data-t="${R.meta.lockAt}" style="color:var(--y);"></b><div style="font-size:.7rem;color:var(--m);">${esc(fmtDt(R.meta.lockAt))} Uhr</div></div>`;
    const others = R.picks ? `<details class="pn" style="margin-top:12px;"><summary>Tipps der Liga (${Object.keys(R.picks).length} Spieler)</summary>${Object.entries(R.picks).map(([n, pk]) => {
      const s = R.summary && R.summary.scores && R.summary.scores[n];
      return `<details class="pn" style="margin-top:6px;"><summary><b>${esc(n)}</b>${s ? ` · ${s.total} Pkt` : ''}${pk.twoXQuestionId ? ` · 2X auf ${esc(pk.twoXQuestionId.toUpperCase())}` : ''}</summary>${Object.keys(R.questions).map(id => `<div style="font-size:.78rem;margin-top:4px;"><b>${id.toUpperCase()}</b> ${esc(answerText(R.questions[id], pk.a[id]))}${s && s.byQ[id] ? ` <span style="color:var(--y);">(${s.byQ[id].pts})</span>` : ''}</div>`).join('')}</details>`;
    }).join('')}</details>` : '';
    return `<div style="font-weight:800;font-size:1.05rem;">${esc(R.meta.title)}</div>${state}${bar(R, me)}
      ${open ? `<div style="font-size:.75rem;color:var(--m);margin:4px 0 8px;">${filled} von ${total} Fragen getippt. Der 2X-Chip verdoppelt die Punkte einer einzigen Frage, du kannst ihn bis zum Abgabeschluss umsetzen.${P.tx ? '' : ' <b style="color:#ff5555;">Noch kein 2X gesetzt.</b>'}</div>` : ''}
      ${Object.keys(R.questions).map(id => questionHtml(R, id, me)).join('')}
      ${open ? `<button class="btn" ${S.pending ? 'disabled' : ''} data-act="pr_save">${S.pending === 'predict' ? '...' : P.dirty ? 'Tipps speichern' : 'Gespeichert ✓ (Änderungen speichern)'}</button>` : ''}${others}`;
  }

  function boardHtml(D) {
    const rows = Object.entries(D.board || {}).map(([n, v]) => ({ n, t: v.total || 0, k: Object.keys(v.races || {}).length })).sort((a, b) => b.t - a.t);
    return rows.length ? `<div style="font-size:.75rem;color:var(--m);margin-bottom:6px;">Predict-Rangliste Formel-1-Saison ${D.season}</div>` + rows.map((r, i) => `<div style="display:flex;gap:10px;padding:7px 0;border-bottom:1px solid var(--line);font-size:.88rem;"><b style="width:24px;">${i + 1}</b><span style="flex:1;${S.login.name === r.n ? 'color:var(--y);font-weight:800;' : ''}">${esc(r.n)}</span><span style="color:var(--m);">${r.k} Rennen</span><b>${r.t}</b></div>`).join('')
      : '<div style="color:var(--m);font-size:.85rem;">Noch kein Rennen ausgewertet.</div>';
  }

  // ---------------------------------------------------------------- Ansicht
  function html() {
    if (!S.login) return '<div style="color:var(--m);font-size:.85rem;">Melde dich an, um beim F1-Predict mitzuspielen.</div>';
    if (!P.fetching && Date.now() - P.last > 60000) setTimeout(() => refresh(false), 0);
    const D = P.data; if (!D) return '<div style="color:var(--m);font-size:.85rem;">Das Predict wird geladen ...</div>';
    const R = cur(), tabs = [['tip', '🔮 Tippen'], ['board', '🏆 Rangliste']];
    let body;
    if (P.view === 'board') body = boardHtml(D);
    else body = (D.races.length > 1 ? `<div class="tabs" style="flex-wrap:nowrap;overflow-x:auto;margin-bottom:10px;">${D.races.map(r => `<button class="tab-btn ${r.id === P.rid ? 'active' : ''}" data-act="pr_race" data-id="${r.id}">${esc(r.meta.title)}</button>`).join('')}</div>` : '')
      + (R ? raceHtml(R, D, S.login.name) : '<div style="color:var(--m);font-size:.85rem;">Für den nächsten Grand Prix wurden noch keine Fragen angelegt.</div>');
    return `<div class="tabs" style="margin-bottom:10px;">${tabs.map(([k, l]) => `<button class="tab-btn ${P.view === k ? 'active' : ''}" data-act="pr_view" data-v="${k}">${l}</button>`).join('')}</div>${body}
      <div style="font-size:.68rem;color:var(--m2);margin-top:10px;">Nur zum Spaß mit Gurkenpunkten, kein Einsatz nötig.</div>`;
  }

  // ---------------------------------------------------------------- Aktionen
  async function act(a, d) {
    const R = cur();
    if (a === 'pr_view') { P.view = d.v; S.msg = ''; return render(); }
    if (a === 'pr_race') { P.rid = d.id; P.dirty = false; P.loaded = ''; const r = cur(); if (r) { P.a = JSON.parse(JSON.stringify(r.mine.a || {})); P.tx = r.mine.twoXQuestionId; P.loaded = r.id; } return render(); }
    if (a === 'pr_pick') { if (R && !R.locked) { P.a[d.q] = P.a[d.q] === d.o ? undefined : d.o; if (P.a[d.q] === undefined) delete P.a[d.q]; P.dirty = true; } return render(); }
    if (a === 'pr_tx') { if (R && !R.locked) { P.tx = P.tx === d.q ? null : d.q; P.dirty = true; } return render(); }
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
