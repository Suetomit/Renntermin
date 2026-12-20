// =====================================================================================
// js/shared/constants.js - Stammdaten, die mehrere Seiten/Module brauchen
// =====================================================================================
// TC     Teamfarben               F1     Punkte pro Platz
// MASTER alle 24 Strecken (Kürzel, Flaggen-Code, Land, Stadt, Hero-Bild, Streckenbild)
// HELM   Team -> Helm-Bild (helmet_<name>.png im Hauptordner)
// DEF    Notfall-Fahrerliste, falls in Firebase noch kein "driverRoster" steht (Admin -> Fahrer pflegt die echte Liste)
// Die Bilddateien liegen im Ordner bilder/ (Zuordnung der Unterordner: js/shared/assets.js).

export const TC = {'Ferrari':'#e8002d','McLaren':'#ff8000','Red Bull':'#3671c6','Mercedes-AMG Petronas':'#27f4d2','Aston Martin':'#358c75','Alpine':'#ff87bc','Williams':'#64c4ff','Visa Cash App RB':'#6692ff','Kick Sauber':'#52e252','Haas':'#b6babd'};
export const F1 = {1:25,2:18,3:15,4:12,5:10,6:8,7:6,8:4,9:2,10:1};

export const MASTER = ('AUS|au|Australien|Melbourne|Australia.avif;CHN|cn|China|Shanghai|China.avif;JPN|jp|Japan|Suzuka|Japan.avif;BHR|bh|Bahrain|Sachir|Bahrain.avif;SAU|sa|Saudi-Arabien|Dschidda|Saudi_Arabia.avif;MIA|us|USA|Miami|Miami.avif;IMO|it|Emilia-Romagna|Imola|Emilia Romagna.avif;MCO|mc|Monaco|Monte Carlo|Monaco.avif;ESP|es|Spanien|Barcelona|Spain.avif;CAN|ca|Kanada|Montreal|Canada.avif;AUT|at|Österreich|Spielberg|Austria.avif;GBR|gb|Großbritannien|Silverstone|Great Britain.avif;BEL|be|Belgien|Spa-Francorchamps|Belgium.avif;HUN|hu|Ungarn|Hungaroring|Hungary.avif;NLD|nl|Niederlande|Zandvoort|Netherlands.avif;ITA|it|Italien|Monza|Italy.avif;AZE|az|Aserbaidschan|Baku|Azerbaijan.avif;SGP|sg|Singapur|Singapur|Singapore.avif;USA|us|USA|Austin|USA.avif;MEX|mx|Mexiko|Mexiko-Stadt|Mexico.avif;BRA|br|Brasilien|São Paulo|Brazil.avif;VGS|us|USA|Las Vegas|Las Vegas.avif;QAT|qa|Katar|Lusail|Qatar.avif;UAE|ae|Ver. Arab. Emirate|Abu Dhabi|Abu Dhabi.avif')
  .split(';').map(s => { const [code, cc, country, city, hero] = s.split('|'); return { code, cc, country, city, hero }; });

const TRK = 'australia-gp,chinese-gp,japanese-gp,bahrain-gp,saudi-arabian-gp,miami-gp,emilia-romagna-gp,monaco-gp,spanish-gp,canadian-gp,austrian-gp,british-gp,belgian-gp,hungarian-gp,dutch-gp,italian-gp,azerbaijan-gp,singapore-gp,united-states-gp,mexican-gp,sao-paulo-gp,las-vegas-gp,qatar-gp,yas-marina-circuit-abu-dhabi-2'.split(',');
MASTER.forEach((m, i) => m.trk = TRK[i] + '.png');
export const HELM = { 'McLaren': 'mclaren', 'Mercedes-AMG Petronas': 'mercedes', 'Ferrari': 'ferrari', 'Red Bull': 'redbull', 'Aston Martin': 'astonmartin', 'Williams': 'williams', 'Alpine': 'alpine', 'Haas': 'haas', 'Visa Cash App RB': 'racingbulls', 'Kick Sauber': 'kicksauber' };
export const DEF = ('Timotheus Müller|Visa Cash App RB|Timo;Pascale Braasch|Visa Cash App RB|Pascale;Niklas Schweisfurth|Aston Martin|Niklas;Tim Löffler|Kick Sauber|Tim;Marcel Walle|Red Bull|Marcel;Yannis Herling|Alpine|Yannis;Eric Walter|Ferrari|Eric;Philipp Juny|McLaren|Philipp;Charles Leclerc|Ferrari|;Lando Norris|McLaren|;Andrea Kimi Antonelli|Mercedes-AMG Petronas|;Max Verstappen|Red Bull|;George Russell|Mercedes-AMG Petronas|;Alex Albon|Williams|;Carlos Sainz|Williams|;Pierre Gasly|Alpine|;Oliver Bearman|Haas|;Nico Hulkenberg|Kick Sauber|;Esteban Ocon|Haas|;Lance Stroll|Aston Martin|')
  .split(';').map(s => { const [name, team, human] = s.split('|'); return { name, team, human: human || null }; });
