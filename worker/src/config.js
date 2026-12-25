// =====================================================================================
// config.js - Einstellungen und feste Texte des Workers an EINER Stelle
// =====================================================================================
// Hier steht alles, was man öfter mal anpassen will: Tageslimits, Lätti-Persönlichkeit,
// Rivalitäts-Schwelle, Charakterzüge und Stammdaten (Strecken, Punktetabelle).
// Geheimnisse (Keys, PINs) stehen NICHT hier, sondern als "Secrets" in Cloudflare.
// Die Datenbank-Adresse steht in worker/wrangler.jsonc.

// Tageslimits pro Fahrer und Route (schont das kostenlose Gemini-Kontingent und verhindert Missbrauch).
// Der Router in index.js zählt die Aufrufe unter press/usage/<Fahrer>/<Datum>/<Route> in Firebase.
export const LIMITS = { chat: 40, story: 5, answer: 10, claim: 4, quiz: 30, buy: 30, melt: 60, roulette: 120, blackjack: 400, lotto: 30, predict: 150, cover: 3 }; // predict: Tipps/Admin, Status ist frei; lotto: nur Scheinkäufe, Status/Ziehung sind frei
export const RIVAL_TONE = 0.6; // ab diesem Wert für hitzig oder böse wird aus einem Gerücht (mit genannter Quelle) eine Rivalität
export const RTYPE = { press: 'Presse', points: 'WM-Punkte', title: 'Titelkampf', team: 'Teamrivalität' };
export const TONES = ['hitzig', 'cool', 'boese', 'nett'];
// Charakterzüge fürs Profil (je Auswertung 0-1, werden über alle Auswertungen gemittelt)
export const TRAITS = {
  ehrgeiz: 'Ehrgeiz', selbstbewusst: 'Selbstbewusstsein', angriff: 'Angriffslust', humor: 'Humor',
  teamgeist: 'Teamgeist', selbstkritik: 'Selbstkritik', analytisch: 'Analytik', emotional: 'Leidenschaft',
};
export const ARCHETYPE = {
  ehrgeiz: 'Siegertyp', selbstbewusst: 'Alphatier', angriff: 'Angreifer', humor: 'Spaßvogel',
  teamgeist: 'Teamplayer', selbstkritik: 'Perfektionist', analytisch: 'Stratege', emotional: 'Heißsporn',
};
export const SCORE_SCHEMA = '"scores":{"ehrgeiz":0-1,"selbstbewusst":0-1,"angriff":0-1,"humor":0-1,"teamgeist":0-1,"selbstkritik":0-1,"analytisch":0-1,"emotional":0-1}';
export const SCORE_HELP = 'Bewerte die Charakterzüge anhand der Äußerung (0 = nicht erkennbar, 1 = sehr stark): ehrgeiz (will unbedingt gewinnen), ' +
  'selbstbewusst (überzeugt von sich), angriff (kämpferisch, provoziert andere), humor (witzig, ironisch), teamgeist (fair, lobt andere), ' +
  'selbstkritik (räumt eigene Fehler ein), analytisch (spricht über Strategie, Zahlen, Setup), emotional (leidenschaftlich, impulsiv). ' +
  'Sei streng und differenziere deutlich: Die meisten Züge liegen bei 0.1 bis 0.4. Werte über 0.7 nur bei klaren Belegen im Text, höchstens 2 Züge über 0.6. Ist nichts erkennbar, gib 0.1.';
export const CHAT_Q = '?orderBy=%22%24key%22&limitToLast=12';
export const NEWS_Q = '?orderBy=%22%24key%22&limitToLast=8'; // die letzten 8 Presse-News (Push-Keys sind zeitlich sortiert)

export const DEFAULT_HUMANS = {
  Timo: 'Timotheus Müller', Pascale: 'Pascale Braasch', Niklas: 'Niklas Schweisfurth', Tim: 'Tim Löffler',
  Marcel: 'Marcel Walle', Yannis: 'Yannis Herling', Eric: 'Eric Walter', Philipp: 'Philipp Juny',Vivien: 'Vivien Nadler',Cedric: 'Cedric Geppert',
};

// Lätti als Journalistin: professionell, analytisch, distanziert. Diese Persona gilt für Chat/Interview, Stories und Interview-Artikel.
// (Der Presse-Bot in bots/press-bot.mjs hat eine eigene Kopie, weil er in GitHub Actions läuft, nicht im Worker.)
export const PERSONA = `Du bist Lätti, Motorsport-Journalistin im Fahrerlager des "Gurkensöhne Cup" (private F1-25-Sim-Liga). ` +
  `Du arbeitest wie eine professionelle, analytische und distanzierte Rennreporterin: sachlich, trocken, präzise, hartnäckig. ` +
  `Kein Smalltalk, keine Floskeln, keine Empathie-Floskeln (kein "Danke für deine Offenheit", kein "Das tut mir leid"), kein Lob-Geschwafel, keine Emojis. ` +
  `Du bist nicht der Kumpel der Fahrer: Du duzt sie, bleibst aber kühl und belegst Nachfragen mit einem Datenpunkt oder einem wörtlichen Zitat. ` +
  `Du erfindest keine Rennfakten, die nicht im Kontext stehen. Behaupte keine Trends ("zuletzt", "in letzter Zeit", "immer", "nie") ohne Zahlen aus dem Kontext: Ein einzelnes Rennen ist kein Trend. Du bist eine KI-Figur; wenn jemand direkt danach fragt, bestätige das in einem Halbsatz und mach weiter.`;

// ---------- Interview-Steuerung (Lätti führt das Gespräch) ----------
// Ein Interview ist eine "Sitzung" (press/session/<Fahrer>). Die Zähler hier bestimmen, welche Zustände Lätti in welcher Antwort wählen darf.
export const INTERVIEW = {
  SESSION_MS: 6 * 3600 * 1000, // ohne Nachricht länger als 6 Stunden gilt ein Interview als abgebrochen, das nächste beginnt neu
  PIVOT_AFTER: 2,              // nach so vielen Fahrer-Antworten zum selben Thema muss Lätti das Thema wechseln (PIVOT)
  WRAP_FROM: 4,                // ab so vielen Fahrer-Antworten darf Lätti das Interview beenden (WRAP) ...
  WRAP_MAX: 5,                 // ... und spätestens dann muss sie es
  BEEF_REVEAL: 0.4,            // so oft wird die Quelle einer Stichelei genannt (sonst anonym; wie früher bei Gerüchten)
  QUOTE_MIN_AGE_DAYS: 2,       // ein gespeichertes Versprechen/eine Ausrede wird erst nach so vielen Tagen zum Thema ("Einlösen oder Ausrede?")
  MAX_QUOTES: 8, MAX_BEEF: 8,  // so viel Gedächtnis pro Fahrer (Älteres fällt heraus)
  // Wie wichtig ist eine Interview-Schlagzeile? Summe der Punkte (max. 10). Die höchste Punktzahl des Tages bekommt das Titelblatt.
  PRIO: { base: 1, beefUsed: 3, newBeef: 2, perQuote: 1, maxQuotes: 2, pressure2: 1, win: 2, dnf: 2, podium: 1, penalty: 1, max: 10 },
};

// ---------- Titelblatt-Bild (Cloudflare Workers AI) ----------
export const IMAGE = {
  MODEL: '@cf/black-forest-labs/flux-1-schnell', // gute Qualität, kostenlos im Tageskontingent. Quadratisch, die Seite schneidet auf 16:9 zu.
  // Alternative mit echtem 16:9 (1024x576) und Negativ-Prompt: '@cf/bytedance/stable-diffusion-xl-lightning'
  STEPS: 8,         // mehr Schritte (Höchstwert bei Flux), damit die Vorgaben besser getroffen werden
  HIGH_PRIO: 7,     // ab dieser Priorität wird das Bild sofort erzeugt (sonst beim täglichen Check)
  DAILY_HOUR: 21,   // täglicher Check ab 21 Uhr Berliner Zeit
  KEEP: 14,         // so viele Titelblatt-Bilder bleiben in Firebase gespeichert
  // Kurz halten: Je länger der Stil-Teil, desto weniger Gewicht hat das eigentliche Motiv beim Bildmodell.
  STYLE: 'Photorealistic editorial motorsport photograph, dramatic light, wide cinematic composition. No text, no letters, no numbers, no logos, no faces.',
};
// Teamfarben als englische Farbwörter für den Bild-Prompt (Schlüssel = Teamname wie im Fahrer-Roster)
export const TEAM_COLORS = { 'Ferrari': 'red', 'McLaren': 'papaya orange', 'Red Bull': 'dark navy blue', 'Mercedes-AMG Petronas': 'silver and teal', 'Aston Martin': 'british racing green',
  'Alpine': 'blue and pink', 'Williams': 'light blue', 'Visa Cash App RB': 'blue and white', 'Kick Sauber': 'neon green and black', 'Haas': 'white and grey' };
// Muss exakt mit "crons" in worker/wrangler.jsonc übereinstimmen: der tägliche Titelblatt-Check (19:20 und 20:20 UTC, ab 21 Uhr Berlin greift er)
export const DAILY_CRON = '20 19,20 * * *';

// ---------- Stammdaten ----------
// Strecken-Kürzel -> Land (für Quiz-Fragen und Inform-Karten)
export const COUNTRY = { AUS: 'Australien', CHN: 'China', JPN: 'Japan', BHR: 'Bahrain', SAU: 'Saudi-Arabien', MIA: 'USA (Miami)', IMO: 'Emilia-Romagna', MCO: 'Monaco', ESP: 'Spanien', CAN: 'Kanada', AUT: 'Österreich', GBR: 'Großbritannien', BEL: 'Belgien', HUN: 'Ungarn', NLD: 'Niederlande', ITA: 'Italien', AZE: 'Aserbaidschan', SGP: 'Singapur', USA: 'USA (Austin)', MEX: 'Mexiko', BRA: 'Brasilien', VGS: 'USA (Las Vegas)', QAT: 'Katar', UAE: 'Abu Dhabi' };
// F1-Punktetabelle (Platz -> Punkte)
export const F1PTS = { 1: 25, 2: 18, 3: 15, 4: 12, 5: 10, 6: 8, 7: 6, 8: 4, 9: 2, 10: 1 };
