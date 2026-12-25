import type { Model } from 'mongoose';
import {
  AutoReplyModel,
  CustomCommandModel,
  ReactionRolePanelModel,
  RecurringReminderModel,
  SavedMessageModel,
} from '../db/models/Automation.js';
import { FormModel } from '../db/models/Community.js';
import { GiveawayModel } from '../db/models/Events.js';
import { GuildConfigModel } from '../db/models/GuildConfig.js';
import { QuarantineModel } from '../db/models/Security.js';
import { invalidateGuildConfig } from './guildConfigCache.js';

/** Replaces channel and role ids in settings, also inside messages such as "Read <#123>". */
export function replaceIds<T>(value: T, ids: Map<string, string>): T {
  if (typeof value === 'string') return value.replace(/\d{17,21}/g, (id) => ids.get(id) ?? id) as T;
  if (Array.isArray(value)) return value.map((item) => replaceIds(item, ids)) as T;
  if (value === null || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaceIds(item, ids)])) as T;
}

/** Everything staff set up that names a channel or role. Records of the past, such as Cases, stay as they were. */
const SETTINGS = [
  AutoReplyModel,
  CustomCommandModel,
  ReactionRolePanelModel,
  RecurringReminderModel,
  SavedMessageModel,
  FormModel,
  GiveawayModel,
  QuarantineModel,
] as unknown as Array<Model<Record<string, unknown>>>;

async function remapDocuments(
  model: Model<Record<string, unknown>>,
  filter: Record<string, string>,
  ids: Map<string, string>
) {
  for (const doc of await model.find(filter).lean<Array<Record<string, unknown>>>()) {
    const changed = Object.entries(doc).flatMap(([key, value]) => {
      if (key === '_id' || key === 'guildId') return [];
      const next = replaceIds(value, ids);
      return JSON.stringify(next) === JSON.stringify(value) ? [] : [[key, next] as const];
    });
    if (changed.length > 0) await model.updateOne({ _id: doc._id }, { $set: Object.fromEntries(changed) });
  }
}

/** A channel or role that was made again has a new id. Without this, NightBot's own settings would point nowhere. */
export async function remapStoredIds(guildId: string, moved: Map<string, string>): Promise<void> {
  const ids = new Map([...moved].filter(([before, after]) => before !== after));
  if (ids.size === 0) return;
  await remapDocuments(GuildConfigModel as unknown as (typeof SETTINGS)[number], { _id: guildId }, ids);
  invalidateGuildConfig(guildId);
  for (const model of SETTINGS) await remapDocuments(model, { guildId }, ids);
}
