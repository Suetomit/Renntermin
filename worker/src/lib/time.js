// =====================================================================================
// lib/time.js - "Wie spät ist es in Berlin?"
// =====================================================================================
// Der Worker läuft auf Cloudflare-Servern in UTC. Die Liga lebt aber in deutscher Zeit
// (Gießen morgens/abends, Tagesquiz pro Kalendertag). Darum rechnen wir hier explizit um.
export function berlinNow() {
  const d = new Date();
  return {
    date: d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }),
    hour: parseInt(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: 'numeric', hourCycle: 'h23' }).format(d), 10),
  };
}
