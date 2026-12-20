// =====================================================================================
// js/config.js - Die EINZIGEN Orte für Adressen und Zugangsdaten der Webseite
// =====================================================================================
// Früher standen diese Werte mehrfach in index.html, admin.html und den Modulen. Jetzt nur noch hier.
//
// FIREBASE_CONFIG: Adresse und Kennung des Firebase-Projekts. Das ist KEIN Geheimnis - jede Webseite, die Firebase nutzt,
//   zeigt diese Werte im Quelltext. Geschützt wird die Datenbank über die Firebase-Regeln (siehe firebase/DATENPFADE.md).
// WORKER_URL: Adresse des Cloudflare-Workers (das Backend für Gurkenpunkte, Karten, Lotto, Lätti ...). Ohne "/" am Ende.
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDDfD7PAl2RoeeSvzp6KnLHw1-ojEeYLaA",
  authDomain: "gurkensohne-cup.firebaseapp.com",
  databaseURL: "https://gurkensohne-cup-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "gurkensohne-cup",
  appId: "1:395947948221:web:8b201ab21470678caa9fd4"
};

export const WORKER_URL = 'https://laetti-press.der-alles-schecker.workers.dev';
