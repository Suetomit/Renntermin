#!/usr/bin/env node
/**
 * Gurkensöhne Cup - Discord Renntermin-Announcer
 * ================================================
 * Zweck: Wird per GitHub Actions Cron alle paar Minuten kurz gestartet,
 * läuft dann durch und beendet sich wieder - läuft NICHT dauerhaft und
 * braucht deshalb keinen eigenen Server.
 *
 * Ablauf:
 *  1. Liest den aktuellen Renntermin (renntermin/confirmedDate/...) aus
 *     der Firebase Realtime Database (dieselbe DB, die auch die Website
 *     nutzt).
 *  2. Vergleicht ihn mit dem zuletzt angekündigten Termin, der unter
 *     discordBot/lastAnnouncedDate in derselben DB gespeichert wird -
 *     das ist das "Gedächtnis" des Bots zwischen den einzelnen Läufen.
 *  3a. Neuer Termin -> legt ein Discord "Scheduled Event" an und postet
 *      eine Nachricht im Ankündigungs-Channel.
 *  3b. Termin wurde aufgehoben -> löscht das alte Scheduled Event wieder
 *      und postet eine kurze Hinweis-Nachricht.
 *  4. Ändert sich nichts, passiert nichts (kein Spam bei jedem Lauf).
 *
 * WICHTIG: Das Skript nutzt NUR die Discord-REST-API (fetch-Aufrufe mit
 * Bot-Token), keine dauerhafte Gateway-Verbindung (discord.js o.ä.) - das
 * ist für einen kurzlebigen Cron-Job genau richtig und braucht keine
 * zusätzlichen npm-Pakete.
 */

// So hängt es zusammen: GitHub Actions startet dieses Skript alle 5 Minuten (.github/workflows/discord-race-announcement.yml).
// Es liest renntermin/ aus Firebase und schreibt NUR in discordBot/ (sein "Gedächtnis") und nach Discord. Die Hilfsfunktionen
// für Firebase und Discord stehen in bots/lib/.
// Benötigte Secrets: FIREBASE_DB_URL, DISCORD_BOT_TOKEN, DISCORD_GUILD_ID, DISCORD_ANNOUNCE_CHANNEL_ID (optional DISCORD_VOICE_CHANNEL_ID, PING_EVERYONE).
import { requireEnv } from './lib/env.mjs';
import { fbGet, fbPut } from './lib/firebase.mjs';
import { discordRequest, postMessage } from './lib/discord.mjs';
import { liste } from '../js/shared/termine.mjs';

const FIREBASE_DB_URL = process.env.FIREBASE_DB_URL; // z.B. https://gurkensohne-cup-default-rtdb.europe-west1.firebasedatabase.app
const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN;
const DISCORD_GUILD_ID = process.env.DISCORD_GUILD_ID;
const DISCORD_ANNOUNCE_CHANNEL_ID = process.env.DISCORD_ANNOUNCE_CHANNEL_ID;
const DISCORD_VOICE_CHANNEL_ID = process.env.DISCORD_VOICE_CHANNEL_ID || null; // optional
const PING_EVERYONE = (process.env.PING_EVERYONE || 'false').toLowerCase() === 'true';

requireEnv('FIREBASE_DB_URL', FIREBASE_DB_URL);
requireEnv('DISCORD_BOT_TOKEN', DISCORD_BOT_TOKEN);
requireEnv('DISCORD_GUILD_ID', DISCORD_GUILD_ID);
requireEnv('DISCORD_ANNOUNCE_CHANNEL_ID', DISCORD_ANNOUNCE_CHANNEL_ID);

function fmtDateGerman(iso) {
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
}

async function createScheduledEvent(dateIso, startTime, endTime) {
  const startISO = new Date(`${dateIso}T${startTime}:00`).toISOString();
  const endISO = new Date(`${dateIso}T${endTime}:00`).toISOString();

  const body = {
    name: '🏁 Gurkensöhne Cup Rennen',
    privacy_level: 2, // GUILD_ONLY (einzig gültiger Wert für Scheduled Events)
    scheduled_start_time: startISO,
    description: `Renntermin des Gurkensöhne Cup am ${fmtDateGerman(dateIso)}, ${startTime}-${endTime} Uhr.`,
  };

  if (DISCORD_VOICE_CHANNEL_ID) {
    // Event ist an einen Voice-Channel gebunden -> Discord übernimmt die
    // Endzeit automatisch beim Verlassen des Channels, muss hier nicht
    // gesetzt werden (darf laut API bei VOICE-Events auch nicht gesetzt sein).
    body.entity_type = 2; // VOICE
    body.channel_id = DISCORD_VOICE_CHANNEL_ID;
  } else {
    // Ohne Voice-Channel: EXTERNAL-Event, braucht zwingend eine Endzeit
    // und einen "Ort" (auch wenn online gefahren wird).
    body.entity_type = 3; // EXTERNAL
    body.scheduled_end_time = endISO;
    body.entity_metadata = { location: 'F1 25 - Online' };
  }

  return discordRequest(`/guilds/${DISCORD_GUILD_ID}/scheduled-events`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

async function deleteScheduledEvent(eventId) {
  try {
    await discordRequest(`/guilds/${DISCORD_GUILD_ID}/scheduled-events/${eventId}`, { method: 'DELETE' });
  } catch (e) {
    // Kein harter Fehler - z.B. wenn das Event bereits manuell gelöscht wurde
    console.warn(`⚠️ Konnte Event ${eventId} nicht löschen (evtl. schon weg): ${e.message}`);
  }
}

// -------------------------------------------------------------------------
// Hauptlogik
// -------------------------------------------------------------------------

async function main() {
  const renntermin = await fbGet('renntermin');
  const state = (await fbGet('discordBot')) || {};

  // Gedächtnis: discordBot/events = { Termin-Schlüssel: { id, date } }, ein Discord-Event pro Termin
  const list = liste(renntermin);
  const key = x => `${x.date}_${x.start.replace(':', '')}`;
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  let done = state.events || {};
  if (!state.events && state.lastAnnouncedDate) { // Übernahme vom alten Format, damit nichts doppelt angekündigt wird
    const x = list.find(t => t.date === state.lastAnnouncedDate);
    done = { [x ? key(x) : 'alt']: { id: state.discordEventId || null, date: state.lastAnnouncedDate } };
  }
  // Aufgehobene Termine (vergangene werden still vergessen)
  for (const [k, ev] of Object.entries(done)) {
    if (list.some(x => key(x) === k)) continue;
    if (ev.date >= today) {
      if (ev.id) await deleteScheduledEvent(ev.id);
      await postMessage(`⚠️ Der Renntermin am **${fmtDateGerman(ev.date)}** wurde wieder aufgehoben.`);
    }
    delete done[k];
  }
  await fbPut('discordBot', { events: done });
  // Neue Termine ankündigen
  for (const x of list) {
    if (done[key(x)] || x.date < today) continue;
    const event = await createScheduledEvent(x.date, x.start, x.end);
    await postMessage(
      `${PING_EVERYONE ? '@everyone ' : ''}🏁 **Neuer Renntermin für den Gurkensöhne Cup!**\n` +
      `📅 ${fmtDateGerman(x.date)}\n🕐 ${x.start} - ${x.end} Uhr\n\n` +
      `Details & Zusage im Discord-Event: https://discord.com/events/${DISCORD_GUILD_ID}/${event.id}`
    );
    done[key(x)] = { id: event.id, date: x.date };
    await fbPut('discordBot', { events: done });
  }
}

main().catch(err => {
  console.error('❌ Fehler im Discord-Bot-Skript:', err);
  process.exit(1);
});
