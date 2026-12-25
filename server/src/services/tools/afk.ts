import type { Message } from 'discord.js';
import { AfkModel } from '../../db/models/Tools.js';
import { tr, type HasLanguage } from '../../i18n/index.js';
import { perGuild } from './memberCache.js';

const REASON_LENGTH = 150;
const TELL_AGAIN_MS = 60_000;
const WELCOME_MS = 10_000;
const MAX_AT_ONCE = 3;

const away = perGuild(async (guildId) =>
  (await AfkModel.find({ guildId }).lean()).map((d) => [d.userId, { reason: d.reason, since: d.since }])
);
const told = new Map<string, number>();

export async function setAfk(guildId: string, userId: string, reason: string, now = new Date()): Promise<void> {
  const entry = { reason: reason.trim().slice(0, REASON_LENGTH), since: now };
  await AfkModel.updateOne({ guildId, userId }, { $set: entry }, { upsert: true });
  (await away.get(guildId)).set(userId, entry);
}

export async function forgetAfk(guildId: string, userId: string): Promise<boolean> {
  const members = await away.get(guildId);
  if (!members.delete(userId)) return false;
  await AfkModel.deleteOne({ guildId, userId });
  return true;
}

/** Runs for every message: ends the writer's AFK, and tells them about mentioned members who are away. */
export async function handleAfkMessage(message: Message, cfg: HasLanguage, now = Date.now()): Promise<void> {
  if (!message.guild) return;
  const members = await away.get(message.guild.id);
  if (members.size === 0) return;
  const quiet = { parse: [] as never[], repliedUser: false };

  if (await forgetAfk(message.guild.id, message.author.id)) {
    const sent = await message
      .reply({ content: tr(cfg, 'Welcome back. You are no longer AFK.'), allowedMentions: quiet })
      .catch(() => null);
    if (sent) setTimeout(() => void sent.delete().catch(() => null), WELCOME_MS).unref?.();
  }

  const lines: string[] = [];
  for (const user of message.mentions.users.values()) {
    const entry = members.get(user.id);
    if (!entry || user.id === message.author.id || lines.length >= MAX_AT_ONCE) continue;
    const key = `${message.channel.id}:${user.id}`;
    if (now - (told.get(key) ?? 0) < TELL_AGAIN_MS) continue;
    told.set(key, now);
    const vars = { name: user.displayName, time: `<t:${Math.floor(entry.since.getTime() / 1000)}:R>` };
    lines.push(
      entry.reason
        ? tr(cfg, '**{name}** is AFK ({time}): {reason}', { ...vars, reason: entry.reason })
        : tr(cfg, '**{name}** is AFK ({time}).', vars)
    );
  }
  if (lines.length) await message.reply({ content: lines.join('\n'), allowedMentions: quiet }).catch(() => null);
  if (told.size > 1000) for (const [key, at] of told) if (now - at >= TELL_AGAIN_MS) told.delete(key);
}
