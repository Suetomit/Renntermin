// =====================================================================================
// bots/lib/config.mjs - Einstellungen, die mehrere Bots gemeinsam brauchen
// =====================================================================================
// Geheimnisse (Tokens, Keys) stehen NICHT hier, sondern als "Secrets" in GitHub
// (Repo -> Settings -> Secrets and variables -> Actions) und werden in den .yml-Dateien übergeben.

// Adresse der Discord-Schnittstelle
export const DISCORD_API = 'https://discord.com/api/v10';

// Adresse der Firebase-Datenbank (nur der rivalry-bot nutzt sie direkt, die anderen Bots bekommen sie als Secret FIREBASE_DB_URL)
export const DB_URL = 'https://gurkensohne-cup-default-rtdb.europe-west1.firebasedatabase.app';

// Discord-Benutzer-IDs der Fahrer (für @Erwähnungen). Neuer Fahrer? Hier eintragen.
// Die ID bekommst du in Discord: Einstellungen -> Erweitert -> Entwicklermodus an, dann Rechtsklick auf den Namen -> "Benutzer-ID kopieren".
export const DRIVER_DISCORD_IDS = {
  'Timo':    '267013828896751617',
  'Niklas':  '434028182031826955',
  'Pascale': '516216838368002069',
  'Tim':     '218849735107149824',
  'Marcel':  '248567421969891330',
  'Yannis':  '337359211401052161',
  'Eric':    '682018019643621425',
  'Philipp': '709137556410728488',
  'Vivien': '924661655684677663',
  'Cedric': '498536155101528084',
  
};

// Notfall-Liste (Kurzname -> voller Name), falls in Firebase noch kein driverRoster steht
export const DEFAULT_HUMANS = {
  Timo: 'Timotheus Müller', Pascale: 'Pascale Braasch', Niklas: 'Niklas Schweisfurth', Tim: 'Tim Löffler',
  Marcel: 'Marcel Walle', Yannis: 'Yannis Herling', Eric: 'Eric Walter', Philipp: 'Philipp Juny', Vivien: 'Vivien Nadler', Cedric: 'Cedric Geppert',
};
