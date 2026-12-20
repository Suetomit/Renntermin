// =====================================================================================
// apply-restructure.mjs - legt Dateien automatisch im Repo an, verschiebt und löscht sie
// =====================================================================================
// Wird von der GitHub-Aktion "Umbau anwenden (einmalig)" gestartet (Reiter Actions -> Run workflow).
// Liest restructure-bundle.json aus demselben Ordner. Darin stehen drei Listen:
//   files:  neue oder geänderte Textdateien samt Inhalt
//   moves:  [alter Pfad, neuer Pfad] - Dateien verschieben (z.B. Bilder in Unterordner); Git merkt sich das als Umzug
//   delete: Dateien oder Ordner löschen
// Die Aktion committet danach alles selbst. Du musst nichts verschieben oder kopieren.
import fs from 'fs';
import path from 'path';

const root = path.resolve(process.argv[2] || '.');
const bundle = JSON.parse(fs.readFileSync(new URL('./restructure-bundle.json', import.meta.url), 'utf8'));
const sicher = rel => { if (path.isAbsolute(rel) || rel.split('/').includes('..')) throw new Error('Unerlaubter Pfad im Paket: ' + rel); return path.join(root, rel); };
let neu = 0, geaendert = 0, gleich = 0, verschoben = 0, uebersprungen = 0;

for (const [rel, inhalt] of Object.entries(bundle.files || {})) {
  const ziel = sicher(rel);
  fs.mkdirSync(path.dirname(ziel), { recursive: true });
  if (!fs.existsSync(ziel)) { fs.writeFileSync(ziel, inhalt); neu++; console.log('neu         ', rel); continue; }
  if (fs.readFileSync(ziel, 'utf8') === inhalt) { gleich++; continue; }
  fs.writeFileSync(ziel, inhalt); geaendert++; console.log('aktualisiert', rel);
}
for (const [von, nach] of bundle.moves || []) {
  const quelle = sicher(von), ziel = sicher(nach);
  if (!fs.existsSync(quelle)) { uebersprungen++; console.log('übersprungen (nicht vorhanden):', von); continue; }
  if (fs.existsSync(ziel)) throw new Error('Ziel existiert schon: ' + nach);
  fs.mkdirSync(path.dirname(ziel), { recursive: true });
  fs.renameSync(quelle, ziel); verschoben++;
}
for (const rel of bundle.delete || []) {
  const ziel = sicher(rel);
  if (fs.existsSync(ziel)) { fs.rmSync(ziel, { recursive: true }); console.log('gelöscht    ', rel); }
}
console.log(`Fertig: ${neu} neu, ${geaendert} aktualisiert, ${gleich} unverändert, ${verschoben} verschoben, ${uebersprungen} übersprungen.`);
