import { PermissionFlagsBits, type Client, type TextChannel } from 'discord.js';
import { AutoPurgeModel } from '../../db/models/Tools.js';
import { getGuildConfig } from '../guildConfigCache.js';

const HOUR_MS = 3_600_000;
/** Discord does not delete older messages in bulk. A minute of room for slow requests. */
const MAX_AGE_MS = 14 * 24 * HOUR_MS - 60_000;
const ROUNDS = 5;
export const NEEDED_TO_PURGE = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.ManageMessages,
] as const;

async function purge(channel: TextChannel, now: number): Promise<void> {
  let before: string | undefined;
  for (let round = 0; round < ROUNDS; round++) {
    const batch = [...(await channel.messages.fetch({ limit: 100, before })).values()];
    const young = batch.filter((m) => now - m.createdTimestamp < MAX_AGE_MS);
    const doomed = young.filter((m) => !m.pinned);
    if (doomed.length) await channel.bulkDelete(doomed, true);
    if (batch.length < 100 || young.length < batch.length) return;
    before = batch.at(-1)!.id;
  }
}

async function run(client: Client, now: number): Promise<void> {
  for (const guild of client.guilds.cache.values()) {
    if (!guild.available) continue;
    const cfg = await getGuildConfig(guild.id);
    if (!cfg.enabledPlugins?.moderation) continue;
    const rules = cfg.moderation.autoPurge ?? [];
    // A removed channel starts fresh when it is added again.
    await AutoPurgeModel.deleteMany({
      guildId: guild.id,
      channelId: { $nin: rules.flatMap((r) => r.channelId ?? []) },
    });
    for (const rule of rules) {
      if (!rule.channelId) continue;
      const who = { guildId: guild.id, channelId: rule.channelId };
      const last = await AutoPurgeModel.findOne(who).lean();
      // The first time only starts the clock.
      if (!last) {
        await AutoPurgeModel.updateOne(who, { $set: { lastRunAt: new Date(now) } }, { upsert: true });
        continue;
      }
      if (now - last.lastRunAt.getTime() < Math.max(1, rule.everyHours) * HOUR_MS) continue;
      await AutoPurgeModel.updateOne(who, { $set: { lastRunAt: new Date(now) } });
      const channel = await guild.channels.fetch(rule.channelId).catch(() => null);
      if (!channel?.isTextBased() || channel.isDMBased()) continue;
      const me = guild.members.me;
      if (!me || !channel.permissionsFor(me)?.has([...NEEDED_TO_PURGE])) continue;
      await purge(channel as TextChannel, now).catch((err) =>
        console.warn(`[NightBot] Could not purge a channel in ${guild.id}:`, err?.message ?? err)
      );
    }
  }
}

let running = false;
let checkedAt = 0;
/** Not waited for by the scheduler: deleting many messages takes a while. */
export async function runAutoPurge(client: Client, now = Date.now()): Promise<void> {
  if (running || now - checkedAt < 60_000) return;
  running = true;
  checkedAt = now;
  try {
    await run(client, now);
  } finally {
    running = false;
  }
}
