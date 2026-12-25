import { ChannelType, type Client, type Guild } from 'discord.js';
import type { VoiceCounter } from '@nightbot/shared';
import { getGuildConfig } from './guildConfigCache.js';
import { noteRename, renameBlockedUntil } from './renameBudget.js';

/** Discord allows two renames in 10 minutes. Using one leaves the other for when staff change the text. */
const UPDATE_EVERY_MS = 10 * 60_000;

/** What each channel showed last, so a change by staff is seen at once. */
const shown = new Map<string, { at: number; text: string }>();

async function count(guild: Guild, counter: VoiceCounter): Promise<number | null> {
  switch (counter.kind) {
    case 'members':
      return guild.memberCount;
    case 'online':
      return (await guild.fetch()).approximatePresenceCount;
    case 'voice':
      return guild.voiceStates.cache.filter((s) => s.channelId && !s.member?.user.bot).size;
    case 'boosts':
      return guild.premiumSubscriptionCount ?? 0;
    case 'role': {
      if (!guild.roles.cache.has(counter.roleId ?? '')) return null;
      return (await guild.roles.fetchMemberCounts()).get(counter.roleId!) ?? 0;
    }
  }
}

export const counterName = (template: string, value: number): string =>
  template.replaceAll('{count}', value.toLocaleString('en-US')).slice(0, 100);

export async function updateCounters(client: Client, now = Date.now()): Promise<void> {
  for (const guild of client.guilds.cache.values()) {
    const cfg = await getGuildConfig(guild.id);
    if (!cfg.enabledPlugins?.voice || !guild.available) continue;
    for (const counter of cfg.voice.counters) {
      const channel = guild.channels.cache.get(counter.channelId ?? '');
      if (channel?.type !== ChannelType.GuildVoice) continue;
      const text = `${counter.kind}:${counter.roleId ?? ''}:${counter.template}`;
      const last = shown.get(channel.id);
      if (last && last.text === text && now - last.at < UPDATE_EVERY_MS) continue;
      if (renameBlockedUntil(channel.id, now) !== null) continue;

      const value = await count(guild, counter).catch(() => null);
      shown.set(channel.id, { at: now, text });
      if (value === null) continue;
      const name = counterName(counter.template, value);
      if (name === channel.name) continue;
      noteRename(channel.id, now);
      // Not waited for: if Discord holds a rename back, the other jobs must go on.
      void channel.setName(name).catch(() => null);
    }
  }
}
