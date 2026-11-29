// F1-Predict Admin für admin.html (Gurkensöhne Cup).
// Echte Formel 1: Fragen vor dem Grand Prix anlegen, danach die ECHTEN Ergebnisse eintragen und auswerten.
// Spricht den Worker (Route /predict) mit dem Namen und PIN des Predict-Admins an (Worker-Variable PREDICT_ADMINS, Standard Timo).
// Der PIN wird nur in dieser Browser-Sitzung (sessionStorage) gemerkt.
const WORKER_URL = 'https://laetti-press.der-alles-schecker.workers.dev';
const QIDS = Array.from({ length: 10 }, (_, i) => 'q' + (i + 1));
const DEF_TITLES = {
  q1: 'Podium: Wer wird Erster, Zweiter, Dritter?', q2: 'Wer fährt im Qualifying (Q3) die schnellste Zeit?', q3: 'Qualifying-Duell: Wer ist schneller?',
  q4: 'In welcher Qualifying-Stufe scheidet das Team aus?', q5: 'Wer fährt die schnellste Rennrunde?', q6: 'Welches Team hat den schnellsten Boxenstopp?',
  q7: 'Wer von diesen Fahrern kommt am weitesten vorn ins Ziel?', q8: 'Wie viele Fahrer werden klassifiziert?', q9: 'In welchem Zielbereich landet der Fahrer?',
  q10: 'Wie viele Safety Cars / VSC gibt es im Grand Prix?',
};
// Startaufstellung als Vorlage (Stand meiner Kenntnis für die Saison 2026, bitte vor dem Rennen prüfen und in den Textfeldern anpassen)
const DRIVERS = ['Russell', 'Antonelli', 'Leclerc', 'Hamilton', 'Norris', 'Piastri', 'Verstappen', 'Hadjar', 'Lawson', 'Lindblad', 'Gasly', 'Colapinto', 'Albon', 'Sainz', 'Alonso', 'Stroll', 'Ocon', 'Bearman', 'Hülkenberg', 'Bortoleto', 'Pérez', 'Bottas'];
const TEAMS = ['Mercedes', 'Ferrari', 'McLaren', 'Red Bull', 'Racing Bulls', 'Alpine', 'Williams', 'Aston Martin', 'Haas', 'Audi', 'Cadillac'];

const ss = { get: k => { try { return sessionStorage.getItem(k) || ''; } catch (e) { return ''; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) { /* egal */ } } };
const parseOpts = txt => String(txt || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => { const i = l.lastIndexOf('='); return i < 0 ? { label: l, pts: NaN } : { label: l.slice(0, i).trim(), pts: Number(l.slice(i + 1).trim()) }; });
const berlinDate = ts => new Date(ts).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
const berlinTime = ts => new Date(ts).toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });

export function setupPredictAdmin({ render, esc }) {
  const F = { name: ss.get('paName') || 'Timo', pin: ss.get('paPin'), data: null, rid: null, loaded: '', res: {}, d: {}, msg: '', busy: false, tried: false };
  const cur = () => F.data && F.data.races.find(r => r.id === F.rid);
  const v = (id, def) => (F.d[id] !== undefined ? F.d[id] : def);

  async function call(payload) {
    F.busy = true; F.msg = ''; render();
    try {
      const r = await fetch(`${WORKER_URL}/predict`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ driver: F.name, pin: F.pin, ...payload }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Fehler ${r.status}`);
      return j;
    } catch (e) { F.msg = e.message === 'Failed to fetch' ? 'Worker nicht erreichbar.' : e.message; return null; }
    finally { F.busy = false; render(); }
  }
  function apply(j, keepForm) {
    F.data = j;
    if (!F.rid || !j.races.some(r => r.id === F.rid)) F.rid = F.rid === '' ? '' : (j.races[0] || {}).id || '';
    const r = cur();
    F.res = r && r.results ? JSON.parse(JSON.stringify(r.results)) : {};
    if (!keepForm) F.d = {};
  }
  async function load() { const j = await call({ action: 'status' }); if (j) { if (!j.isAdmin) { F.msg = 'Dieser Name ist kein Predict-Admin.'; F.data = null; } else apply(j); } }

  function defs(R, q) { const x = R && R.questions[q]; return { title: x ? x.title : DEF_TITLES[q], opts: x ? x.options.map(o => `${o.label} = ${o.pts}`).join('\n') : '' }; }

  function html() {
    const head = '<div class="card"><h2>🔮 F1-Predict (echte Formel 1)</h2>';
    if (!F.data) {
      if (F.pin && !F.tried && !F.busy) { F.tried = true; setTimeout(load, 0); }
      return `${head}<div class="sub" style="margin-bottom:8px">Anmelden mit Admin-Name und persönlichem Liga-PIN.</div>
        <input id="pa_name" value="${esc(F.name)}" placeholder="Name" style="margin-bottom:8px"><input id="pa_pin" type="password" value="${esc(F.pin)}" placeholder="PIN">
        <button class="btn" data-pa="login" ${F.busy ? 'disabled' : ''}>Anmelden</button><div class="msg">${esc(F.msg)}</div></div>`;
    }
    const D = F.data, R = cur(), m = R && R.meta, locked = R && R.locked, frozen = R && (R.settled || R.resultsDone);
    let h = `${head}<div class="pick">${D.races.map(r => `<button class="${r.id === F.rid ? 'on' : ''}" data-pa="race" data-v="${esc(r.id)}">${esc(r.meta.title)}${r.settled ? ' ✓' : ''}</button>`).join('')}<button class="${F.rid === '' ? 'on' : ''}" data-pa="race" data-v="">+ Neuer Grand Prix</button></div>
      <div class="sub" style="margin-bottom:8px">Optionen pro Zeile: <b>Name = Punkte</b>. Ergebnisse sind die echten Ergebnisse des Grand Prix.</div>
      <div class="g2"><input id="pa_year" type="number" placeholder="Jahr" value="${esc(v('pa_year', m ? m.season : D.suggest.year))}"><input id="pa_num" type="number" min="1" max="30" placeholder="Runde (1 bis 30)" value="${esc(v('pa_num', m ? m.num : D.suggest.num))}"></div>
      <input id="pa_title" placeholder="Titel, z. B. GP Abu Dhabi" value="${esc(v('pa_title', m ? m.title : ''))}" style="margin-bottom:8px">
      <div class="g2"><input id="pa_ld" type="date" value="${esc(v('pa_ld', m ? berlinDate(m.lockAt) : ''))}"><input id="pa_lt" type="time" value="${esc(v('pa_lt', m ? berlinTime(m.lockAt) : '14:00'))}"></div>
      <div class="sub">Abgabeschluss in deutscher Zeit, z. B. Quali-Start.${locked ? ' <b style="color:var(--gold)">Lock vorbei: Fragen sind gesperrt, nur Titel und Zeit änderbar.</b>' : ''}</div>`;
    h += QIDS.map(q => { const d = defs(R, q); return `<details style="margin-top:8px" ${q === 'q1' ? 'open' : ''}><summary><b>${q.toUpperCase()}</b> ${esc(v('pa_t_' + q, d.title)).slice(0, 55)}</summary>
      <input id="pa_t_${q}" value="${esc(v('pa_t_' + q, d.title))}" style="margin:6px 0" ${locked ? 'disabled' : ''}>
      <textarea id="pa_o_${q}" rows="${q === 'q1' ? 8 : 4}" style="width:100%;background:var(--bg);border:1px solid var(--line);color:var(--tx);border-radius:8px;padding:9px;font:inherit" placeholder="Option = Punkte" ${locked ? 'disabled' : ''}>${esc(v('pa_o_' + q, d.opts))}</textarea>
      ${locked ? '' : `<button class="mini" data-pa="fill" data-q="${q}" data-k="d">Alle Fahrer</button> <button class="mini" data-pa="fill" data-q="${q}" data-k="t">Alle Teams</button>`}</details>`; }).join('');
    h += `<button class="btn" data-pa="save" ${F.busy ? 'disabled' : ''}>Grand Prix speichern</button>`;
    if (R) {
      h += `<h2 style="margin-top:20px">Ergebnisse: ${esc(m.title)}</h2>`;
      if (!locked) h += `<div class="sub">Ergebnisse gehen erst nach dem Abgabeschluss. ${R.players.length} Spieler haben schon getippt.</div>`;
      else {
        h += `<div class="sub" style="margin-bottom:6px">${R.players.length} Spieler haben getippt.${frozen ? ' Ergebnisse sind eingefroren.' : ''}</div>` + Object.entries(R.questions).map(([id, q]) => {
          const r = F.res[id] || {}, vd = !!r.void;
          const inp = q.type === 'podium'
            ? ['p1', 'p2', 'p3'].map((s, i) => `<div class="row" style="border:0"><b style="width:30px">P${i + 1}</b><select data-par="${id}:${s}" ${vd || frozen ? 'disabled' : ''}><option value="">–</option>${q.options.map(o => `<option value="${esc(o.id)}" ${r[s] === o.id ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></div>`).join('')
            : q.options.map(o => `<label class="row" style="border:0"><input type="checkbox" data-pac="${id}:${esc(o.id)}" ${(r.correct || []).includes(o.id) ? 'checked' : ''} ${vd || frozen ? 'disabled' : ''}><span class="grow">${esc(o.label)}</span></label>`).join('');
          return `<div style="margin-top:10px;padding-top:8px;border-top:1px solid var(--line)"><b>${id.toUpperCase()}</b> ${esc(q.title)}${inp}<label class="row sub" style="border:0"><input type="checkbox" data-pav="${id}" ${vd ? 'checked' : ''} ${frozen ? 'disabled' : ''}><span>Frage annullieren (0 Punkte für alle)</span></label></div>`;
        }).join('');
        if (!frozen) h += `<button class="btn ghost" data-pa="results" ${F.busy ? 'disabled' : ''}>Ergebnisse speichern</button>`;
        if (!R.settled) h += `<button class="btn red" data-pa="settle" ${F.busy ? 'disabled' : ''}>${R.resultsDone ? 'Auszahlung fortsetzen' : 'Auswerten und Punkte auszahlen'}</button><div class="sub" style="margin-top:6px">Vorher die Ergebnisse speichern. Mehrfaches Klicken ist ungefährlich, jede Auszahlung passiert nur einmal.</div>`;
      }
    }
    return h + `<div class="msg">${esc(F.msg)}</div><button class="del" data-pa="logout" style="margin-top:10px">Predict-Abmelden</button></div>`;
  }

  document.addEventListener('input', e => { const t = e.target; if (t.id && t.id.startsWith('pa_')) { F.d[t.id] = t.value; if (t.id === 'pa_name') { F.name = t.value; ss.set('paName', t.value); } if (t.id === 'pa_pin') { F.pin = t.value; ss.set('paPin', t.value); } } });
  document.addEventListener('change', e => {
    const t = e.target, k = t.dataset || {};
    if (k.par) { const [q, s] = k.par.split(':'); F.res[q] = { ...(F.res[q] || {}), [s]: t.value }; }
    else if (k.pac) { const [q, o] = k.pac.split(':'), c = new Set((F.res[q] && F.res[q].correct) || []); t.checked ? c.add(o) : c.delete(o); F.res[q] = { correct: [...c] }; }
    else if (k.pav) { F.res[k.pav] = t.checked ? { void: true } : {}; render(); }
  });
  document.addEventListener('click', async e => {
    const t = e.target.closest('[data-pa]'); if (!t) return;
    const a = t.dataset.pa, R = cur();
    if (a === 'login') { F.tried = true; await load(); }
    else if (a === 'logout') { F.data = null; F.pin = ''; F.tried = false; ss.set('paPin', ''); render(); }
    else if (a === 'race') { F.rid = t.dataset.v; F.d = {}; const r = cur(); F.res = r && r.results ? JSON.parse(JSON.stringify(r.results)) : {}; render(); }
    else if (a === 'fill') { F.d['pa_o_' + t.dataset.q] = (t.dataset.k === 'd' ? DRIVERS : TEAMS).map(n => `${n} = 10`).join('\n'); render(); }
    else if (F.busy) return;
    else if (a === 'save') {
      const questions = {};
      if (!(R && R.locked)) for (const q of QIDS) { const d = defs(R, q), opts = parseOpts(v('pa_o_' + q, d.opts)); if (opts.length) questions[q] = { title: v('pa_t_' + q, d.title), options: opts }; }
      const body = { action: 'adminSave', year: v('pa_year', R ? R.meta.season : F.data.suggest.year), num: v('pa_num', R ? R.meta.num : F.data.suggest.num), title: v('pa_title', R ? R.meta.title : ''),
        lockDate: v('pa_ld', R ? berlinDate(R.meta.lockAt) : ''), lockTime: v('pa_lt', R ? berlinTime(R.meta.lockAt) : '14:00'), ...(R && R.locked ? {} : { questions }) };
      const j = await call(body);
      if (j) { F.rid = j.savedId; F.d = {}; apply(j); F.msg = 'Gespeichert ✓'; render(); }
    } else if (a === 'results' && R) {
      const results = {};
      for (const [id, q] of Object.entries(R.questions)) {
        const r = F.res[id]; if (!r) continue;
        if (r.void) results[id] = { void: true };
        else if (q.type === 'podium' && r.p1 && r.p2 && r.p3) results[id] = { p1: r.p1, p2: r.p2, p3: r.p3 };
        else if (q.type === 'single' && (r.correct || []).length) results[id] = { correct: r.correct };
      }
      if (!Object.keys(results).length) { F.msg = 'Noch nichts ausgefüllt.'; return render(); }
      const j = await call({ action: 'adminResults', raceId: R.id, results });
      if (j) { apply(j, true); F.msg = 'Ergebnisse gespeichert ✓'; render(); }
    } else if (a === 'settle' && R) {
      if (!confirm('Jetzt auswerten und Gurkenpunkte auszahlen? Das lässt sich nicht rückgängig machen.')) return;
      const j = await call({ action: 'adminSettle', raceId: R.id });
      if (j) { apply(j, true); F.msg = 'Ausgewertet, Punkte sind ausgezahlt ✓'; render(); }
    }
  });
  return { html };
}
