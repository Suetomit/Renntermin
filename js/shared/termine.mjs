// Renntermine: gemeinsame Regeln für Website, Admin und Discord-Bots.
// Firebase renntermin/confirmed = Liste aller Termine {date,start,end}. confirmedDate/Start/End spiegeln den ersten.
const min = t => { const [a, b] = t.split(':').map(Number); return a * 60 + b; };
export const hhmm = n => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
const arr = v => Object.values(v || {}).filter(Boolean);
const sortiert = l => l.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));

// Ohne confirmedDate gibt es keinen Termin (so wirkt auch "Termin aufheben" alter Seiten)
export function liste(rt) {
  if (!rt || !rt.confirmedDate) return [];
  const l = arr(rt.confirmed), erster = { date: rt.confirmedDate, start: rt.confirmedStart || '14:00', end: rt.confirmedEnd || '18:00' };
  if (!l.some(x => x.date === erster.date && x.start === erster.start)) l.push(erster);
  return sortiert(l);
}
export function felder(l) {
  sortiert(l);
  return { confirmed: l.length ? l : null, confirmedDate: l[0]?.date ?? null, confirmedStart: l[0]?.start ?? null, confirmedEnd: l[0]?.end ?? null };
}
// Überschneidet sich das Zeitfenster (Minuten) mit einem schon bestätigten Termin?
export const ueberlappt = (l, w) => l.some(x => x.date === w.date && w.from < min(x.end) && w.to > min(x.start));
// Alle Zeitfenster, in denen ALLE genannten Fahrer können (auch zwei pro Tag)
export function fenster(persons, namen) {
  const slots = n => arr(persons).filter(p => p.name === n).flatMap(p => arr(p.slots));
  const tage = [...new Set(arr(persons).flatMap(p => arr(p.slots).map(s => s.date)))].sort();
  return tage.flatMap(date => {
    let gemeinsam = [[0, 1440]];
    for (const n of namen) {
      const eigene = slots(n).filter(s => s.date === date).map(s => [min(s.from), min(s.to)]);
      gemeinsam = gemeinsam.flatMap(([a, b]) => eigene.map(([c, d]) => [Math.max(a, c), Math.min(b, d)])).filter(([a, b]) => a < b);
    }
    return gemeinsam.sort((x, y) => x[0] - y[0]).map(([from, to]) => ({ date, from, to }));
  });
}
