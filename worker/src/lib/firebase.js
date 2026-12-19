// =====================================================================================
// lib/firebase.js - So spricht der Worker mit der Firebase-Datenbank
// =====================================================================================
// System-Überblick: Browser (GitHub Pages) -> Worker -> Firebase Realtime Database.
// Der Worker nutzt die REST-Schnittstelle der Datenbank (Adresse = Variable FIREBASE_DB_URL).
//
// Anmeldung: Gibt es das Secret FIREBASE_SERVICE_ACCOUNT, meldet sich der Worker damit an
// und darf auch schreiben, wenn die Datenbank-Regeln für alle anderen gesperrt sind.
// Ohne dieses Secret arbeitet er unangemeldet (so läuft es aktuell, die Regeln sind noch offen).
//
// mkdb(env) liefert die Werkzeuge: get / put / post / mutate.
// mutate() ist wichtig: Es liest einen Wert, ändert ihn und schreibt nur, wenn ihn in der
// Zwischenzeit niemand anderes geändert hat (ETag-Prüfung). So werden Gurkenpunkte nie doppelt ausgegeben.
import { sleep } from './util.js';

// Anmeldung bei Firebase per Service-Account (OAuth2-Token, wird zwischengespeichert). Ohne Secret: unangemeldet wie bisher.
let TOKEN = null;
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uStr = str => b64u(new TextEncoder().encode(str));
export async function dbToken(env) {
  if (!env.FIREBASE_SERVICE_ACCOUNT) return null;
  if (TOKEN && TOKEN.exp > Date.now() + 60000) return TOKEN.value;
  let sa; try { sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT); } catch { throw new Error('FIREBASE_SERVICE_ACCOUNT ist kein gültiges JSON.'); }
  const now = Math.floor(Date.now() / 1000);
  const head = b64uStr(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64uStr(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const pem = String(sa.private_key || '').replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), c => c.charCodeAt(0)), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${claim}`));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${b64u(sig)}` }),
  });
  if (!r.ok) throw new Error(`Firebase-Anmeldung fehlgeschlagen (${r.status}). Stimmt das Secret FIREBASE_SERVICE_ACCOUNT?`);
  const j = await r.json();
  TOKEN = { value: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return TOKEN.value;
}

export function mkdb(env) {
  const base = env.FIREBASE_DB_URL;
  const req = async (method, path, data, q = '') => {
    const tok = await dbToken(env);
    const url = `${base}/${path}.json${q}${tok ? (q ? '&' : '?') + 'access_token=' + encodeURIComponent(tok) : ''}`;
    const r = await fetch(url, { method, body: data === undefined ? undefined : JSON.stringify(data) });
    if (!r.ok) throw new Error(`Firebase ${method} ${path}: ${r.status}`);
    return r.json();
  };
  // Atomare Änderung eines Knotens: lesen, ändern, nur schreiben wenn sich der Knoten inzwischen nicht verändert hat (Firebase-ETag).
  // fn(aktuellerWert) gibt { next, out } zurück und darf Fehler werfen. So lassen sich Punkte nicht doppelt ausgeben.
  const mutate = async (path, fn, tries = 6) => {
    for (let i = 0; i < tries; i++) {
      const tok = await dbToken(env), url = `${base}/${path}.json${tok ? '?access_token=' + encodeURIComponent(tok) : ''}`;
      const g = await fetch(url, { headers: { 'X-Firebase-ETag': 'true' } });
      if (!g.ok) throw new Error(`Firebase GET ${path}: ${g.status}`);
      const etag = g.headers.get('ETag'), cur = await g.json();
      const { next, out } = await fn(cur);
      const p = await fetch(url, { method: 'PUT', headers: { 'if-match': etag || 'null_etag' }, body: JSON.stringify(next) });
      if (p.ok) return out;
      if (p.status !== 412) throw new Error(`Firebase PUT ${path}: ${p.status}`);
      await sleep(30 * (i + 1));
    }
    throw new Error('Gerade ist viel los, bitte gleich nochmal versuchen.');
  };
  return { get: (p, q) => req('GET', p, undefined, q), put: (p, d) => req('PUT', p, d), post: (p, d) => req('POST', p, d), mutate };
}
