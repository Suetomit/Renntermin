// =====================================================================================
// bots/lib/discord.mjs - So sprechen die Bots mit Discord
// =====================================================================================
// Nur die Web-Schnittstelle (REST) mit dem Bot-Token, keine dauerhafte Verbindung - passt zu kurzen Cron-Läufen.
// Benötigte Secrets: DISCORD_BOT_TOKEN, DISCORD_ANNOUNCE_CHANNEL_ID (und für Events DISCORD_GUILD_ID).
import { DISCORD_API } from './config.mjs';

export async function discordRequest(endpoint, options = {}) {
  const res = await fetch(`${DISCORD_API}${endpoint}`, {
    ...options,
    headers: {
      Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Discord API ${endpoint} fehlgeschlagen: ${res.status} ${body}`);
  }
  if (res.status === 204) return null;
  return res.json();
}

// Nachricht in den Ankündigungs-Channel schreiben
export async function postMessage(content) {
  await discordRequest(`/channels/${process.env.DISCORD_ANNOUNCE_CHANNEL_ID}/messages`, {
    method: 'POST',
    body: JSON.stringify({ content }),
  });
}
