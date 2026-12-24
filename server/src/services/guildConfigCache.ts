import { GuildConfigModel, withDefaultSections, type GuildConfigDoc } from '../db/models/GuildConfig.js';

interface CacheEntry {
  doc: GuildConfigDoc;
  expiresAt: number;
}

const CACHE_TTL_MS = 60_000;
const cache = new Map<string, CacheEntry>();

export async function getGuildConfig(guildId: string): Promise<GuildConfigDoc> {
  const now = Date.now();
  const cached = cache.get(guildId);
  if (cached && cached.expiresAt > now) {
    return cached.doc;
  }

  let doc = await GuildConfigModel.findById(guildId).lean<GuildConfigDoc | null>();
  if (!doc) {
    doc = await GuildConfigModel.findByIdAndUpdate(
      guildId,
      { $setOnInsert: { _id: guildId } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    ).lean<GuildConfigDoc | null>();
  }
  if (!doc) {
    throw new Error(`Failed to initialize GuildConfig for guild ${guildId}`);
  }

  const complete = withDefaultSections(doc);
  cache.set(guildId, { doc: complete, expiresAt: now + CACHE_TTL_MS });
  return complete;
}

export async function updateGuildConfig(guildId: string, update: Record<string, unknown>): Promise<GuildConfigDoc> {
  const updated = await GuildConfigModel.findByIdAndUpdate(guildId, update, {
    upsert: true,
    returnDocument: 'after',
    setDefaultsOnInsert: true,
  }).lean<GuildConfigDoc | null>();
  if (!updated) {
    throw new Error(`Failed to update GuildConfig for guild ${guildId}`);
  }
  const complete = withDefaultSections(updated);
  cache.set(guildId, { doc: complete, expiresAt: Date.now() + CACHE_TTL_MS });
  return complete;
}

export function invalidateGuildConfig(guildId: string): void {
  cache.delete(guildId);
}

export function clearGuildConfigCache(): void {
  cache.clear();
}
