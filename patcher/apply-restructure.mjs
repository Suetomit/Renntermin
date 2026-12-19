// =====================================================================================
// apply-restructure.mjs - legt die neuen Ordner/Dateien des Umbaus automatisch im Repo an
// =====================================================================================
// Wird von der GitHub-Aktion "Umbau anwenden (einmalig)" gestartet (Reiter Actions -> Run workflow).
// Liest restructure-bundle.json (darin stehen alle neuen Dateien samt Inhalt) und schreibt sie ins Repo.
// - Es werden NUR neue Dateien angelegt (worker/, telemetry/, firebase/, .gitignore).
// - Bestehende Seiten-Dateien (index.html, admin.html, Bots, Bilder ...) werden NICHT angefasst.
// - Die Aktion committet danach alles selbst. Du musst nichts verschieben oder kopieren.
import fs from 'fs';
import path from 'path';

const root = path.resolve(process.argv[2] || '.');
const bundle = JSON.parse(fs.readFileSync(new URL('./restructure-bundle.json', import.meta.url), 'utf8'));
let neu = 0, geaendert = 0, gleich = 0;

for (const [rel, inhalt] of Object.entries(bundle.files)) {
  if (path.isAbsolute(rel) || rel.split('/').includes('..')) throw new Error('Unerlaubter Pfad im Paket: ' + rel);
  const ziel = path.join(root, rel);
  fs.mkdirSync(path.dirname(ziel), { recursive: true });
  if (!fs.existsSync(ziel)) { fs.writeFileSync(ziel, inhalt); neu++; console.log('neu        ', rel); continue; }
  if (fs.readFileSync(ziel, 'utf8') === inhalt) { gleich++; continue; }
  fs.writeFileSync(ziel, inhalt); geaendert++; console.log('aktualisiert', rel);
}
for (const rel of bundle.delete || []) {
  if (path.isAbsolute(rel) || rel.split('/').includes('..')) throw new Error('Unerlaubter Pfad im Paket: ' + rel);
  const ziel = path.join(root, rel);
  if (fs.existsSync(ziel)) { fs.rmSync(ziel, { recursive: true }); console.log('gelöscht   ', rel); }
}
console.log(`Fertig: ${neu} neu, ${geaendert} aktualisiert, ${gleich} unverändert.`);
