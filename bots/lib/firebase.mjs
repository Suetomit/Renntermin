// =====================================================================================
// bots/lib/firebase.mjs - So sprechen die Bots mit der Firebase-Datenbank
// =====================================================================================
// Einfache Web-Anfragen (REST) gegen die Adresse aus dem Secret FIREBASE_DB_URL - kein extra Paket nötig.
// Die Bots laufen kurz per GitHub Actions, schauen in die Datenbank, handeln und beenden sich wieder.
// Hinweis: Die Bots melden sich aktuell NICHT an (die Datenbank-Regeln sind noch offen).
export async function fb(method, path, data, query = '') {
  const res = await fetch(`${process.env.FIREBASE_DB_URL}/${path}.json${query}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  if (!res.ok) throw new Error(`Firebase ${method} ${path} fehlgeschlagen: ${res.status} ${await res.text()}`);
  return res.json();
}
export const fbGet = (path, query) => fb('GET', path, undefined, query);
export const fbPut = (path, data) => fb('PUT', path, data);
export const fbPatch = (path, data) => fb('PATCH', path, data);
