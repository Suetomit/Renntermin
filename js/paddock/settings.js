// Einstellungen der Beta, nur auf diesem Gerät gespeichert.
const KEY = 'paddock.settings';
let s = { animationsEnabled: true, echtModus: false };
try { s = { ...s, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (e) { /* Standard */ }
export const get = k => s[k];
export const set = (k, v) => { s[k] = v; try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* egal */ } };
