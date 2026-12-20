// =====================================================================================
// js/shared/assets.js - Wo liegt welches Bild? (img("dateiname.png") liefert den Pfad)
// =====================================================================================
// Alle Bilder liegen im Ordner bilder/, sortiert in Unterordner. In Firebase (Admin -> Fahrer-Foto, Design-Hintergrund) und im
// Worker stehen weiterhin nur die reinen Dateinamen. Diese Funktion setzt davor den richtigen Ordner:
//
//   helmet_<team>.png        -> bilder/helme/        Helme der Teams
//   principal_<name>.png     -> bilder/teamchefs/    Teamchef-Karten
//   icon_<name>_<stufe>.png  -> bilder/icons/        Icon-Karten (Legenden)
//   <strecke>-gp.png         -> bilder/strecken/     Streckengrafiken (und yas-marina-circuit-abu-dhabi-2.png)
//   <Land>.avif              -> bilder/laender/      Hintergrundbilder pro Land (Hero)
//   podium-<kuerzel>.gif     -> bilder/podium/       Podium-Bilder
//   logo, favicon, Banner, Hintergründe (Liste unten) -> bilder/allgemein/
//   alles andere             -> bilder/fahrer/       Fahrerfotos
//
// Sonderfälle: Ein https-Link oder data:-Bild bleibt unverändert. Wer einen Ordner mitgibt (z.B. "allgemein/neu.jpg"),
// bekommt "bilder/" davorgesetzt.
const BILDER = 'bilder';
// Streckengrafiken, die nicht auf "-gp.png" enden
const STRECKEN_EXTRA = new Set(['yas-marina-circuit-abu-dhabi-2.png']);
const ALLGEMEIN = new Set(['logo.png', 'favicon.png', 'header_banner.png', 'f1 hintergrund.jpg', 'fcf8dc1c08a3856e790c3ca249f3a930.jpg']);

export function folderOf(name) {
  if (/^helmet_/i.test(name)) return 'helme';
  if (/^principal_/i.test(name)) return 'teamchefs';
  if (/^icon_/i.test(name)) return 'icons';
  if (/^podium-/i.test(name)) return 'podium';
  if (/-gp\.(png|jpe?g|webp)$/i.test(name) || STRECKEN_EXTRA.has(name)) return 'strecken';
  if (/\.avif$/i.test(name)) return 'laender';
  if (ALLGEMEIN.has(name)) return 'allgemein';
  return 'fahrer';
}

export function img(name) {
  const n = String(name == null ? '' : name).trim();
  if (!n) return '';
  if (/^(https?:|data:|blob:|\/\/)/i.test(n)) return n;
  if (n.startsWith(BILDER + '/')) return n;
  if (n.includes('/')) return `${BILDER}/${n}`;
  return `${BILDER}/${folderOf(n)}/${n}`;
}
