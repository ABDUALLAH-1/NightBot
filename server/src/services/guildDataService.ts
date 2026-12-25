import mongoose from 'mongoose';
import '../db/models/Automation.js';
import '../db/models/Community.js';
import '../db/models/Events.js';
import '../db/models/Levels.js';
import '../db/models/Moderation.js';
import '../db/models/NightNews.js';
import '../db/models/Security.js';
import '../db/models/Social.js';
import '../db/models/Tools.js';
import '../db/models/Economy.js';
import { flushCoins, forgetServerCoins } from './wallet.js';
import '../db/models/Tickets.js';
import '../db/models/Voice.js';
import { GuildConfigModel } from '../db/models/GuildConfig.js';
import { ScheduledTaskModel } from '../db/models/System.js';
import { invalidateGuildConfig } from './guildConfigCache.js';
import { flushXp, forgetServerXp } from './levelStore.js';

/** How long a server's data is kept after it removes the bot, so an accidental kick loses nothing. */
export const GUILD_DATA_RETENTION_MS = 30 * 86_400_000;

const DELETE_KIND = 'guild_data_delete';

/** Remembers which bot account serves these servers, so another bot on the same database never touches them. */
export async function markGuildsServed(guildIds: string[], botId: string): Promise<void> {
  if (guildIds.length === 0) return;
  await GuildConfigModel.updateMany({ _id: { $in: guildIds } }, { $set: { botId } });
}

export async function scheduleGuildDataDeletion(guildId: string, botId: string, now = new Date()): Promise<void> {
  await ScheduledTaskModel.updateOne(
    { kind: DELETE_KIND, guildId, status: 'pending' },
    {
      $setOnInsert: {
        targetId: guildId,
        payload: { botId },
        executeAt: new Date(now.getTime() + GUILD_DATA_RETENTION_MS),
      },
    },
    { upsert: true }
  );
}

export async function cancelGuildDataDeletion(guildIds: string[]): Promise<void> {
  if (guildIds.length === 0) return;
  await ScheduledTaskModel.updateMany(
    { kind: DELETE_KIND, guildId: { $in: guildIds }, status: 'pending' },
    { $set: { status: 'cancelled' } }
  );
}

/**
 * Catches servers that added or removed the bot while it was offline. Only servers this bot account
 * is known to have served are considered, and an empty server list (a login problem) changes nothing.
 */
export async function reconcileDepartedGuilds(presentIds: string[], botId: string, now = new Date()): Promise<void> {
  if (presentIds.length === 0) return;
  await markGuildsServed(presentIds, botId);
  await cancelGuildDataDeletion(presentIds);
  const departed = await GuildConfigModel.find({ botId, _id: { $nin: presentIds } })
    .select('_id')
    .lean<Array<{ _id: string }>>();
  for (const { _id } of departed) await scheduleGuildDataDeletion(_id, botId, now);
}

export function isGuildDeletionDue(
  task: { guildId?: string | null; payload?: unknown },
  botId: string | undefined,
  isPresent: (guildId: string) => boolean
): 'delete' | 'cancel' | 'not_ours' {
  const owner = (task.payload as { botId?: string } | undefined)?.botId;
  if (!task.guildId || !owner || owner !== botId) return 'not_ours';
  return isPresent(task.guildId) ? 'cancel' : 'delete';
}

/** Deletes everything stored for one server, in every collection that has a `guildId`. */
export async function deleteGuildData(guildId: string): Promise<void> {
  // An empty or missing id would turn the filter into "match everything".
  if (!/^\d{17,21}$/.test(guildId ?? '')) throw new Error(`Refusing to delete data for "${guildId}"`);

  // XP still in memory would be saved again after the deletion.
  forgetServerXp(guildId);
  await flushXp();
  forgetServerCoins(guildId);
  await flushCoins();

  for (const model of Object.values(mongoose.models)) {
    if (!model.schema.path('guildId')) continue;
    const filter =
      model.modelName === ScheduledTaskModel.modelName
        ? // Reminders belong to the member who set them; the running task must stay to be marked done.
          { guildId, kind: { $nin: [DELETE_KIND, 'personal_reminder'] } }
        : { guildId };
    await model.deleteMany(filter);
  }
  await GuildConfigModel.deleteOne({ _id: guildId });
  invalidateGuildConfig(guildId);
}
