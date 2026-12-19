// =====================================================================================
// cards/v3.js - Sammelkarten Version 3: Teamchefs, Icons, Karten-only-Fahrer, Pool und Ziehung
// =====================================================================================
// Ergänzt cards/core.js. Genutzt von routes/cards.js (Shop) und beim Einschmelzen.
import { PACKS, TIERS, QUICKSELL, RARITY_RANGE, STAT_KEYS, AI, secureRng, rarityOf, weightOf, gesOf, buildBaseS1, buildNextBase } from './core.js';

// Gurkensöhne Cup - Karten-Erweiterung (Kartenversion 3). Ergänzt cards/core.js, ohne es umzuschreiben.
// Neu: Punkte-Grid-Flag, Teamchefs, Icons (Baby/Normal/Prime), Karten-only-Fahrer, neue Pool-/Ziehungslogik.
// Der Worker nutzt von hier: buildBaseV3, buildNextBaseV3, buildPoolV3, rollPackV3, configV3 (statt der Core-Varianten).
// Zufall IMMER im Worker (crypto), nie im Browser.


// ------------------------------------------------------------ 1. Punkte-Grid
// Roster-Eintrag mit inPointsGrid:false = nur Bild/Karte. Fehlt das Feld, gilt true (alte Daten bleiben gültig).
// Solche Fahrer dürfen nie in Wertung, Ergebnis-Eingabe, Elo, Rivalitäten oder Ansehen auftauchen.
const inGrid = d => !!d && d.inPointsGrid !== false;
const gridRoster = roster => (roster || []).filter(inGrid);

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const idSafe = s => String(s).replace(/[^A-Za-z0-9_-]/g, '_');
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const lastOf = n => norm(n).split(/\s+/).pop();
const mean = a => a.reduce((t, v) => t + v, 0) / a.length;
const fin = c => { c.rarity = c.rarity || rarityOf(c.ges); c.weight = c.weight ?? weightOf(c.ges); return c; };
const mk = (keys, base, ges, off) => Object.fromEntries(keys.map((k, i) => [k, clamp(base + off[i], 40, 99)]));

// ------------------------------------------------------------ 2. Teamchefs
const PRINCIPAL_KEYS = ['str', 'dev', 'lea', 'pit', 'nrv'];
const PRINCIPAL_LABELS = [['str', 'STR', 'Strategie'], ['dev', 'ENT', 'Entwicklung'], ['lea', 'FÜH', 'Führung'], ['pit', 'BOX', 'Boxencrew'], ['nrv', 'NRV', 'Nerven']];
// Aktuelle Teamchefs (Stand F1 25 Spiel), Saison-Karten. off = Profil, Summe immer 0, damit der Durchschnitt genau GES ergibt.
const PRINCIPALS = {
  stella: { name: 'Andrea Stella', team: 'McLaren', ges: 85, off: [3, 2, 1, -3, -3] },
  wolff: { name: 'Toto Wolff', team: 'Mercedes-AMG Petronas', ges: 86, off: [3, 1, 2, -2, -4] },
  horner: { name: 'Christian Horner', team: 'Red Bull', ges: 84, off: [1, 2, 2, -1, -4] },
  vasseur: { name: 'Frédéric Vasseur', team: 'Ferrari', ges: 76, off: [-3, 2, 1, 0, 0] },
  vowles: { name: 'James Vowles', team: 'Williams', ges: 73, off: [-2, 3, 1, -1, -1] },
  krack: { name: 'Mike Krack', team: 'Aston Martin', ges: 68, off: [-1, 0, 2, -2, 1] },
  komatsu: { name: 'Ayao Komatsu', team: 'Haas', ges: 66, off: [0, 1, 2, -1, -2] },
  mekies: { name: 'Laurent Mekies', team: 'Visa Cash App RB', ges: 65, off: [1, 0, 0, 2, -3] },
  oakes: { name: 'Oliver Oakes', team: 'Alpine', ges: 62, off: [0, -1, 2, -1, 0] },
  alunni: { name: 'Alessandro Alunni Bravi', team: 'Kick Sauber', ges: 59, off: [-1, 0, 1, 0, 0] },
};
// Legenden-Teamchefs: saisonunabhängig (season 0), immer im Pool
const LEGEND_PRINCIPALS = {
  brawn: { name: 'Ross Brawn', ges: 91, off: [3, 5, 3, -4, -7] },
  dennis: { name: 'Ron Dennis', ges: 89, off: [1, 4, 5, -3, -7] },
  todt: { name: 'Jean Todt', ges: 88, off: [2, 0, 6, -2, -6] },
  briatore: { name: 'Flavio Briatore', ges: 85, off: [5, -3, 4, -2, -4] },
};
const principalCard = (id, o, season, legend) => fin({
  key: `principal:S${season}:${id}`, id, kind: 'principal', season, name: o.name, short: o.name.split(' ').pop(), team: legend ? '' : o.team,
  photo: `principal_${id}.png`, badges: legend ? ['Legende'] : ['Teamchef'], stats: mk(PRINCIPAL_KEYS, o.ges, o.ges, o.off), ges: 0,
});
function buildPrincipals(season) {
  const out = {};
  for (const [id, o] of Object.entries(PRINCIPALS)) { const c = principalCard(id, o, season, false); c.ges = Math.round(mean(PRINCIPAL_KEYS.map(k => c.stats[k]))); c.rarity = rarityOf(c.ges); c.weight = weightOf(c.ges); out[c.key] = c; }
  return out;
}

// ------------------------------------------------------------ 3. Icons (Baby, Normal, Prime)
// Ein Icon = 3 Karten desselben Fahrers. Peak = GES der Prime-Karte. Baby (frühe Karriere) ist schnell, aber unkonstant, Prime ist das Beste.
const ICON_STAGES = ['baby', 'normal', 'prime'];
const ICON_META = {
  baby:   { label: 'Baby',   rarity: 'IB', delta: -16, adj: [4, -2, -6, 5, -1],  w: 0.70, quicksell: 60 },
  normal: { label: 'Normal', rarity: 'IN', delta: -5,  adj: [0, 0, 0, 0, 0],     w: 0.25, quicksell: 110 },
  prime:  { label: 'Prime',  rarity: 'IP', delta: 0,   adj: [1, 2, 3, -1, -5],   w: 0.05, quicksell: 250 },
};
const ICON_RARITIES = ['IB', 'IN', 'IP'];
// Wahrscheinlichkeit PRO KARTE, dass statt der normalen Stufe ein Icon kommt (Stufe danach nach ICON_META.w)
const ICON_CHANCE = { bronze: 0, silber: 0.004, gold: 0.015, spezial: 0.05 };
const ICONS = {
  senna: { name: 'Ayrton Senna', peak: 95, off: [5, 1, -2, 4, -8] }, schumacher: { name: 'Michael Schumacher', peak: 96, off: [1, 3, 4, 1, -9] },
  prost: { name: 'Alain Prost', peak: 92, off: [-2, 2, 6, -4, -2] }, lauda: { name: 'Niki Lauda', peak: 90, off: [-3, 1, 5, -5, 2] },
  fangio: { name: 'Juan Manuel Fangio', peak: 93, off: [2, 2, 3, 0, -7] }, clark: { name: 'Jim Clark', peak: 92, off: [4, 2, 2, -2, -6] },
  stewart: { name: 'Jackie Stewart', peak: 89, off: [0, 1, 3, -2, -2] }, vettel: { name: 'Sebastian Vettel', peak: 91, off: [2, 3, 1, 1, -7] },
  raikkonen: { name: 'Kimi Räikkönen', peak: 88, off: [3, -1, -3, 2, -1] }, hakkinen: { name: 'Mika Häkkinen', peak: 89, off: [3, 1, 0, 0, -4] },
  mansell: { name: 'Nigel Mansell', peak: 86, off: [0, 0, -3, 6, -3] }, button: { name: 'Jenson Button', peak: 84, off: [-2, -1, 4, -4, 3] },
};
function buildIcons() {
  const out = {};
  for (const [id, o] of Object.entries(ICONS)) for (const st of ICON_STAGES) {
    const m = ICON_META[st], base = o.peak + m.delta, stats = Object.fromEntries(STAT_KEYS.map((k, i) => [k, clamp(base + o.off[i] + m.adj[i], 40, 99)]));
    const peakW = clamp(1.5 - (o.peak - 84) / 12, 0.5, 1.5);
    out[`icon:${id}:${st}`] = { key: `icon:${id}:${st}`, id: `${id}_${st}`, kind: 'icon', season: 0, icon: id, stage: st, name: o.name, short: o.name.split(' ').pop(),
      photo: `icon_${id}_${st}.png`, badges: [`${m.label}-Icon`], stats, ges: gesOf(stats), rarity: m.rarity, weight: +peakW.toFixed(3) };
  }
  return out;
}
const buildPermanent = () => {
  const out = buildIcons();
  for (const [id, o] of Object.entries(LEGEND_PRINCIPALS)) { const c = principalCard(id, o, 0, true); c.ges = Math.round(mean(PRINCIPAL_KEYS.map(k => c.stats[k]))); c.rarity = rarityOf(c.ges); c.weight = weightOf(c.ges); out[c.key] = c; }
  return out;
};

// ------------------------------------------------------------ 1b. Karten-only-Fahrer (Bild, aber nicht im Grid)
// Passt der Nachname zu einem KI-Seed aus cards-core, bekommt dieser nur Foto/Team aus dem Roster (macht cards-core schon).
// Alle anderen inPointsGrid:false-Fahrer bekommen eine eigene Karte mit Flachprofil aus cardGes (Standard 60).
function buildCardOnly(roster, season) {
  const seeded = new Set(Object.keys(AI)), out = {};
  for (const d of roster || []) {
    if (!d || d.inPointsGrid !== false || !d.name || seeded.has(lastOf(d.name))) continue;
    const g = clamp(Math.round(+d.cardGes || 60), 40, 99), id = 'C_' + idSafe(norm(d.name)), stats = Object.fromEntries(STAT_KEYS.map(k => [k, g]));
    const c = fin({ key: `driver:S${season}:${id}`, id, kind: 'driver', season, name: d.name, short: d.name.split(' ').pop(), human: false, src: 'a:' + lastOf(d.name), rosterName: d.name,
      team: d.team || '', photo: d.photo || '', badges: ['Kartenfahrer'], stats, ges: gesOf(stats) });
    out[c.key] = c;
  }
  return out;
}

// ------------------------------------------------------------ Basiskarten
function buildBaseV3(roster) {
  return { ...buildBaseS1(roster), ...buildPrincipals(1), ...buildCardOnly(roster, 1), ...buildPermanent() };
}
// Ab Saison 2: Teams/Strecken/Teamchefs werden übernommen (Teamchef-Werte bleiben, siehe offene Fragen), Fahrer aus Ergebnissen neu gemischt.
function buildNextBaseV3(season, prevCards, prevRR, roster) {
  const out = buildNextBase(season, prevCards, prevRR, roster);
  for (const [k, c] of Object.entries(buildCardOnly(roster, season))) if (!out[k]) out[k] = c;
  return { ...out, ...buildPermanent() };
}

// ------------------------------------------------------------ Pool und Ziehung
function buildPoolV3(defs, season, maxRace) {
  const byRarity = { B: [], S: [], G: [] }, icons = { IB: [], IN: [], IP: [] };
  for (const c of Object.values(defs.cards || {})) {
    if (icons[c.rarity]) icons[c.rarity].push({ key: c.key, weight: c.weight });
    else if (byRarity[c.rarity] && (c.season === season || c.season === 0)) byRarity[c.rarity].push({ key: c.key, weight: c.weight });
  }
  const specials = Object.values(defs.specials || {}).filter(s => s.season === season && s.race >= maxRace - 2).map(s => ({ key: 'special:' + s.id, weight: 1 }));
  return { byRarity, icons, specials };
}
const pickW = (items, rng) => { const t = items.reduce((a, x) => a + x.weight, 0); let r = rng() * t; for (const x of items) { r -= x.weight; if (r < 0) return x; } return items[items.length - 1]; };
function rollPackV3(packKey, pool, rng = secureRng) {
  const { n, p } = PACKS[packKey], ic = ICON_CHANCE[packKey] || 0, out = [];
  for (let i = 0; i < n; i++) {
    if (ic > 0 && rng() < ic) {
      let r = rng(), st = 'baby';
      for (const s of ICON_STAGES) { if (r < ICON_META[s].w) { st = s; break; } r -= ICON_META[s].w; }
      const list = pool.icons[ICON_META[st].rarity];
      if (list && list.length) { out.push(pickW(list, rng).key); continue; }
    }
    let tier = 'B', r = rng();
    for (let t = 0; t < p.length; t++) { if (r < p[t]) { tier = TIERS[t]; break; } r -= p[t]; }
    if (tier === 'X' && pool.specials.length) { out.push(pickW(pool.specials, rng).key); continue; }
    if (tier === 'X') tier = 'G';
    out.push(pickW(pool.byRarity[tier].length ? pool.byRarity[tier] : pool.byRarity.S, rng).key);
  }
  return out;
}
// Wird im Worker als defs.config gespeichert (Client liest packs, quicksell, ranges, icon)
const configV3 = () => ({
  packs: PACKS,
  quicksell: { ...QUICKSELL, IB: ICON_META.baby.quicksell, IN: ICON_META.normal.quicksell, IP: ICON_META.prime.quicksell },
  ranges: { ...RARITY_RANGE, IB: [68, 80], IN: [78, 92], IP: [84, 99] },
  icon: { chance: ICON_CHANCE, stages: Object.fromEntries(ICON_STAGES.map(s => [s, ICON_META[s].w])) },
});
const pAnyIcon = packKey => 1 - (1 - (ICON_CHANCE[packKey] || 0)) ** PACKS[packKey].n;


export { inGrid, gridRoster, PRINCIPAL_KEYS, PRINCIPAL_LABELS, PRINCIPALS, LEGEND_PRINCIPALS, buildPrincipals, ICON_STAGES, ICON_META, ICON_RARITIES, ICON_CHANCE, ICONS, buildIcons, buildPermanent, buildCardOnly, buildBaseV3, buildNextBaseV3, buildPoolV3, rollPackV3, configV3, pAnyIcon };
