// Alle Stationen an einer Stelle. views: [Name, Ansicht aus main.js, Tab im Gurkengarten]
// tabs: diese Garten-Tabs sind in der Station sichtbar. x/y (Prozent) nutzt später die Karte.
export const STATIONS = [
  { id: 'paddock', label: 'Paddock', mode: 'world', views: [['Start', 'home']], icon: 'M3 11l9-8 9 8M5 10v10h14V10' },
  { id: 'pit', label: 'Pit Wall', mode: 'broadcast', x: 20, y: 30, views: [['Live', 'live'], ['Kalender', 'rennen']], icon: 'M5 21V4h13l-3 4 3 4H5' },
  { id: 'leitung', label: 'Rennleitung', mode: 'broadcast', x: 50, y: 20, views: [['Termine', 'termin']], icon: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5' },
  { id: 'daten', label: 'Daten', mode: 'broadcast', x: 80, y: 30, views: [['Wertung', 'wertung'], ['Stats', 'stats'], ['Gurken-Liga', 'garden', 'liga']], icon: 'M5 20V11M12 20V4M19 20v-6' },
  { id: 'presse', label: 'Media-Pen', mode: 'world', x: 22, y: 70, views: [['Lätti', 'presse'], ['Klatsch', 'garden', 'gossip']], backdrop: 'linear-gradient(#1b1a30,#0e1a14)', icon: 'M9 5a3 3 0 016 0v6a3 3 0 01-6 0zM5 11a7 7 0 0014 0M12 18v3' },
  { id: 'garten', label: 'Garten', mode: 'world', x: 50, y: 80, views: [['Garten', 'garden', 'garden']], tabs: ['garden', 'quiz'], backdrop: 'linear-gradient(#10281a,#07110b)', icon: 'M12 21v-9M12 12C6 12 5 7 5 5c5 0 7 3 7 7zM12 14c5 0 7-3 7-7-4 0-7 2-7 7z' },
  { id: 'vip', label: 'VIP', mode: 'world', x: 78, y: 70, views: [['Lounge', 'garden', 'cards']], tabs: ['cards', 'casino', 'lotto', 'predict'], backdrop: 'linear-gradient(#2a1630,#0e1a14)', icon: 'M12 3l3 6 6 1-4.500 4 1 7-5.500-3-5.500 3 1-7L3 10l6-1z' },
];
export const icon = s => `<svg class="pdi" viewBox="0 0 24 24" aria-hidden="true"><path d="${s.icon}"/></svg>`;
