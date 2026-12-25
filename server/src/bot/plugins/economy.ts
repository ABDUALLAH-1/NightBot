import type { Message } from 'discord.js';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { earnMessageCoins, payLevel, takeBackCoins } from '../../services/wallet.js';

/** A message deleted later than this keeps its Coins. */
const REMEMBER_MESSAGES_MS = 15 * 60_000;
const rewarded = new Map<string, { guildId: string; userId: string; amount: number; at: number }>();

/** Called for messages that are no command and that Automod left alone. */
export function awardMessageCoins(message: Message, cfg: GuildConfigDoc, now = Date.now()): void {
  const { member, guild, channel } = message;
  const { economy } = cfg;
  if (!cfg.enabledPlugins?.economy || !economy.chat.enabled || !guild || !member || message.system) return;
  if (channel.isDMBased() || member.user.bot) return;
  const places = [channel.id, channel.parentId, channel.parent?.parentId];
  if (places.some((id) => id && economy.ignoredChannels.includes(id))) return;
  if (economy.ignoredRoles.some((id) => member.roles.cache.has(id))) return;

  const { min, max, cooldownSec } = economy.chat;
  const amount = min + Math.floor(Math.random() * (max - min + 1));
  const earned = earnMessageCoins(guild.id, member.id, amount, cooldownSec * 1000, now);
  if (earned === 0) return;
  for (const [id, entry] of rewarded) {
    if (now - entry.at <= REMEMBER_MESSAGES_MS) break;
    rewarded.delete(id);
  }
  rewarded.set(message.id, { guildId: guild.id, userId: member.id, amount: earned, at: now });
}

/** Deleted messages earn nothing, whoever deleted them. */
export async function takeBackMessageCoins(messageIds: Iterable<string>, now = Date.now()): Promise<void> {
  for (const id of messageIds) {
    const entry = rewarded.get(id);
    if (!entry || !rewarded.delete(id)) continue;
    if (now - entry.at <= REMEMBER_MESSAGES_MS) await takeBackCoins(entry.guildId, entry.userId, entry.amount);
  }
}

export async function payLevelCoins(cfg: GuildConfigDoc, guildId: string, userId: string, level: number) {
  if (!cfg.enabledPlugins?.economy || cfg.economy.perLevel === 0) return;
  await payLevel(guildId, userId, level, cfg.economy.perLevel).catch((err) =>
    console.error('[NightBot] Could not pay Coins for a level:', err)
  );
}
