// =====================================================================================
// bots/lib/env.mjs - Prüft, ob die nötigen GitHub-Secrets da sind
// =====================================================================================
// Die Bots bekommen ihre Geheimnisse als "Umgebungsvariablen" aus der .yml-Datei (dort aus den GitHub-Secrets).
// Fehlt eines, brechen sie mit einer verständlichen Meldung ab.
export function requireEnv(name, value) {
  if (!value) {
    console.error(`❌ Fehlende Umgebungsvariable: ${name} (als GitHub Secret gesetzt?)`);
    process.exit(1);
  }
}
