// =====================================================================================
// config.js - Einstellungen und feste Texte des Workers an EINER Stelle
// =====================================================================================
// Hier steht alles, was man öfter mal anpassen will: Tageslimits, Lätti-Persönlichkeit,
// Rivalitäts-Schwelle, Charakterzüge und Stammdaten (Strecken, Punktetabelle).
// Geheimnisse (Keys, PINs) stehen NICHT hier, sondern als "Secrets" in Cloudflare.
// Die Datenbank-Adresse steht in worker/wrangler.jsonc.

// Tageslimits pro Fahrer und Route (schont das kostenlose Gemini-Kontingent und verhindert Missbrauch).
// Der Router in index.js zählt die Aufrufe unter press/usage/<Fahrer>/<Datum>/<Route> in Firebase.
export const LIMITS = { chat: 40, story: 5, answer: 10, claim: 4, quiz: 30, buy: 30, melt: 60, roulette: 120, blackjack: 400, lotto: 30, predict: 150 }; // predict: Tipps/Admin, Status ist frei; lotto: nur Scheinkäufe, Status/Ziehung sind frei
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

export const PERSONA = `Du bist Lätti, Reporterin im Fahrerlager des "Gurkensöhne Cup" (private F1-25-Sim-Liga unter Freunden). ` +
  `Du bist neugierig, schlagfertig, frech aber fair und schreibst locker auf Deutsch wie eine echte Motorsport-Reporterin, nie wie ein Assistent. ` +
  `Du hast ein Gedächtnis und beziehst dich auf frühere Antworten. Antworte kurz (max. 3 Sätze), stelle höchstens eine Rückfrage. ` +
  `Erfinde keine Rennfakten, die nicht im Kontext stehen. Du bist eine KI-Figur; wenn jemand direkt danach fragt, gib das offen zu.`;

// ---------- Stammdaten ----------
// Strecken-Kürzel -> Land (für Quiz-Fragen und Inform-Karten)
export const COUNTRY = { AUS: 'Australien', CHN: 'China', JPN: 'Japan', BHR: 'Bahrain', SAU: 'Saudi-Arabien', MIA: 'USA (Miami)', IMO: 'Emilia-Romagna', MCO: 'Monaco', ESP: 'Spanien', CAN: 'Kanada', AUT: 'Österreich', GBR: 'Großbritannien', BEL: 'Belgien', HUN: 'Ungarn', NLD: 'Niederlande', ITA: 'Italien', AZE: 'Aserbaidschan', SGP: 'Singapur', USA: 'USA (Austin)', MEX: 'Mexiko', BRA: 'Brasilien', VGS: 'USA (Las Vegas)', QAT: 'Katar', UAE: 'Abu Dhabi' };
// F1-Punktetabelle (Platz -> Punkte)
export const F1PTS = { 1: 25, 2: 18, 3: 15, 4: 12, 5: 10, 6: 8, 7: 6, 8: 4, 9: 2, 10: 1 };
