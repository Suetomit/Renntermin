// Alle Stationen an einer Stelle. views: [Name, Ansicht aus main.js, Tab im Gurkengarten]
// tabs: diese Garten-Tabs sind in der Station sichtbar. box ist der Hotspot auf der Karte.
// Kartenbild hier austauschen; box = [links, oben, Breite, Höhe] in Prozent
export const MAP = { src: 'bilder/allgemein/paddock-map.webp', size: [1344, 756] };
const bild = (pos, a = .78) => `linear-gradient(rgba(10,18,13,${a}),rgba(10,18,13,.93)),url(${MAP.src}) ${pos}/auto 130% #0e1a14`;

export const STATIONS = [
  { id: 'paddock', label: 'Paddock', mode: 'world', views: [['Start', 'home']], icon: 'M3 11l9-8 9 8M5 10v10h14V10' },
  { id: 'pit', label: 'Pit Wall', mode: 'broadcast', box: [0, 42, 31, 45], backdrop: bild('0% 80%', .88), views: [['Live', 'live'], ['Kalender', 'rennen']], icon: 'M5 21V4h13l-3 4 3 4H5' },
  { id: 'leitung', label: 'Rennleitung', mode: 'broadcast', box: [4, 5, 26, 35], backdrop: bild('8% 0%', .88), views: [['Termine', 'termin']], icon: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5' },
  { id: 'daten', label: 'Daten', mode: 'broadcast', box: [36, 4, 28, 42], backdrop: bild('48% 0%', .88), views: [['Wertung', 'wertung'], ['Stats', 'stats']], icon: 'M5 20V11M12 20V4M19 20v-6' },
  { id: 'presse', label: 'Media-Pen', mode: 'world', box: [68, 9, 31, 38], views: [['Lätti', 'presse'], ['Klatsch', 'garden', 'gossip']], backdrop: bild('100% 0'), icon: 'M9 5a3 3 0 016 0v6a3 3 0 01-6 0zM5 11a7 7 0 0014 0M12 18v3' },
  { id: 'garten', label: 'Garten', mode: 'world', box: [33, 55, 36, 44], views: [['Garten', 'garden', 'garden']], tabs: ['garden', 'quiz', 'liga'], backdrop: bild('55% 100%'), icon: 'M12 21v-9M12 12C6 12 5 7 5 5c5 0 7 3 7 7zM12 14c5 0 7-3 7-7-4 0-7 2-7 7z' },
  { id: 'vip', label: 'VIP', mode: 'world', box: [72, 50, 27, 36], views: [['Lounge', 'garden', 'cards']], tabs: ['cards', 'casino', 'lotto', 'predict'], backdrop: bild('98% 80%'), icon: 'M12 3l3 6 6 1-4.500 4 1 7-5.500-3-5.500 3 1-7L3 10l6-1z' },
];
export const icon = s => `<svg class="pdi" viewBox="0 0 24 24" aria-hidden="true"><path d="${s.icon}"/></svg>`;
