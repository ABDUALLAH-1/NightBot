import { ChannelType, PermissionFlagsBits, type Message } from 'discord.js';
import { HighlightModel } from '../../db/models/Tools.js';
import { tr, type HasLanguage } from '../../i18n/index.js';
import { perGuild } from './memberCache.js';

export const HIGHLIGHT_LIMITS = { WORDS: 10, MIN: 2, MAX: 30 } as const;
const QUIET_MS = 5 * 60_000;
const MAX_PER_MESSAGE = 10;

/** Lower case, and without Arabic vowel marks and lengthening, so spellings match. */
const plain = (text: string) => text.toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g, '');
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const saysWord = (content: string, word: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${escape(plain(word))}(?![\\p{L}\\p{N}])`, 'u').test(plain(content));

const lists = perGuild(async (guildId) =>
  (await HighlightModel.find({ guildId }).lean()).map((d) => [d.userId, d.words])
);
/** When a member last wrote in a channel, or was last told about it. */
const busy = new Map<string, number>();

export const wordsOf = async (guildId: string, userId: string) => (await lists.get(guildId)).get(userId) ?? [];

export async function saveWords(guildId: string, userId: string, words: string[]): Promise<void> {
  const map = await lists.get(guildId);
  if (words.length) {
    await HighlightModel.updateOne({ guildId, userId }, { $set: { words } }, { upsert: true });
    map.set(userId, words);
  } else {
    await HighlightModel.deleteOne({ guildId, userId });
    map.delete(userId);
  }
}

export async function handleHighlights(message: Message, cfg: HasLanguage, now = Date.now()): Promise<void> {
  const { guild, channel } = message;
  if (!guild || !message.content || channel.isDMBased()) return;
  const map = await lists.get(guild.id);
  if (map.size === 0) return;
  busy.set(`${channel.id}:${message.author.id}`, now);
  // Who is in a private thread is not known reliably, so nothing from one is passed on.
  if (channel.type === ChannelType.PrivateThread) return;

  let sent = 0;
  for (const [userId, words] of map) {
    if (sent >= MAX_PER_MESSAGE) break;
    if (userId === message.author.id || message.mentions.users.has(userId)) continue;
    const word = words.find((w) => saysWord(message.content, w));
    const key = `${channel.id}:${userId}`;
    if (!word || now - (busy.get(key) ?? 0) < QUIET_MS) continue;
    const member = await guild.members.fetch(userId).catch(() => null);
    const can = member && channel.permissionsFor(member);
    if (!member || !can?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory])) continue;
    busy.set(key, now);
    sent++;
    const excerpt = message.content.slice(0, 200).replace(/\n/g, ' ');
    await member
      .send({
        content: `${tr(cfg, '**{word}** was said in <#{channel}> ({server}):', {
          word,
          channel: channel.id,
          server: guild.name,
        })}\n> ${excerpt}\n${message.url}`,
        allowedMentions: { parse: [] },
      })
      .catch(() => null);
  }
  if (busy.size > 5000) for (const [key, at] of busy) if (now - at >= QUIET_MS) busy.delete(key);
}
