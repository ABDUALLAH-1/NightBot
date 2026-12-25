import { levelProgress, MAX_XP } from '@nightbot/shared';
import { MemberLevelModel, type MemberLevelDoc } from '../db/models/Levels.js';

/** Members who did nothing for this long are dropped from memory. Longer than the longest cooldown. */
const FORGET_AFTER_MS = 15 * 60_000;
const SAVE_EVERY_MS = 30_000;

interface Entry {
  guildId: string;
  userId: string;
  xp: number;
  /** The highest level already announced, so losing and regaining XP does not announce it twice. */
  announced: number;
  name: string;
  avatarUrl: string;
  inServer: boolean;
  /** Changed since the last save. */
  dirty: boolean;
  usedAt: number;
  lastTextAt: number;
}

export interface MemberInfo {
  guildId: string;
  userId: string;
  name: string;
  avatarUrl: string;
}

const entries = new Map<string, Entry>();
const loading = new Map<string, Promise<Entry>>();
const keyOf = (guildId: string, userId: string) => `${guildId}:${userId}`;

/** The one copy of a member's XP this process works with. Two callers at once get the same one. */
async function entryOf(guildId: string, userId: string): Promise<Entry> {
  const key = keyOf(guildId, userId);
  const known = entries.get(key);
  if (known) {
    known.usedAt = Date.now();
    return known;
  }
  const running = loading.get(key);
  if (running) return running;
  const load = (async () => {
    const doc = await MemberLevelModel.findOne({ guildId, userId }).lean<MemberLevelDoc | null>();
    const xp = doc?.xp ?? 0;
    const entry: Entry = {
      guildId,
      userId,
      xp,
      announced: levelProgress(xp).level,
      name: doc?.name ?? '',
      avatarUrl: doc?.avatarUrl ?? '',
      inServer: doc?.inServer ?? true,
      dirty: false,
      usedAt: Date.now(),
      lastTextAt: 0,
    };
    entries.set(key, entry);
    return entry;
  })();
  loading.set(key, load);
  try {
    return await load;
  } finally {
    loading.delete(key);
  }
}

const change = (entry: Entry, xp: number) => {
  const next = Math.min(MAX_XP, Math.max(0, Math.floor(xp)));
  if (next !== entry.xp) entry.dirty = true;
  entry.xp = next;
};

/** Returns the new level when the member just reached one for the first time, or null. */
function earn(entry: Entry, member: MemberInfo, amount: number): number | null {
  change(entry, entry.xp + amount);
  entry.name = member.name;
  entry.avatarUrl = member.avatarUrl;
  const { level } = levelProgress(entry.xp);
  if (level <= entry.announced) return null;
  entry.announced = level;
  return level;
}

/** XP for a message. `earned` is 0 while the member still has to wait. */
export async function earnTextXp(
  member: MemberInfo,
  amount: number,
  cooldownMs: number,
  now = Date.now()
): Promise<{ earned: number; newLevel: number | null }> {
  const entry = await entryOf(member.guildId, member.userId);
  // Nothing may be awaited between this check and the change, or two quick messages would both count.
  if (now - entry.lastTextAt < cooldownMs) return { earned: 0, newLevel: null };
  entry.lastTextAt = now;
  return { earned: amount, newLevel: earn(entry, member, amount) };
}

export async function earnXp(member: MemberInfo, amount: number): Promise<number | null> {
  return earn(await entryOf(member.guildId, member.userId), member, amount);
}

/** Takes back XP, for example when the message that earned it was deleted. */
export async function takeBackXp(guildId: string, userId: string, amount: number): Promise<void> {
  const entry = await entryOf(guildId, userId);
  change(entry, entry.xp - amount);
}

/** For staff: works out the new XP from the current one and saves it at once. `info` is null for someone who left. */
export async function editXp(
  guildId: string,
  userId: string,
  edit: (xp: number) => number,
  info: MemberInfo | null
): Promise<{ xp: number; level: number }> {
  const entry = await entryOf(guildId, userId);
  change(entry, edit(entry.xp));
  if (info) Object.assign(entry, { name: info.name, avatarUrl: info.avatarUrl });
  entry.announced = levelProgress(entry.xp).level;
  entry.dirty = true;
  await flushXp();
  return { xp: entry.xp, level: entry.announced };
}

export const xpOf = async (guildId: string, userId: string): Promise<number> => (await entryOf(guildId, userId)).xp;

let saving: Promise<void> | null = null;

async function save(): Promise<void> {
  const changed = [...entries.values()].filter((e) => e.dirty);
  if (changed.length === 0) return;
  for (const entry of changed) entry.dirty = false;
  try {
    // Whole values, not "add 20": saving the same thing twice changes nothing.
    await MemberLevelModel.bulkWrite(
      changed.map(({ guildId, userId, xp, name, avatarUrl, inServer }) => ({
        updateOne: {
          filter: { guildId, userId },
          update: { $set: { xp, name, avatarUrl, inServer } },
          upsert: true,
        },
      })),
      { ordered: false }
    );
  } catch (err) {
    for (const entry of changed) entry.dirty = true;
    throw err;
  }
}

/** Saves everything that changed. Saves run one after another, so an older value never lands last. */
export async function flushXp(): Promise<void> {
  while (saving) await saving.catch(() => undefined);
  saving = save();
  try {
    await saving;
  } finally {
    saving = null;
  }
}

let lastSave = 0;

/** Called often by the scheduler; saves about every 30 seconds and forgets members who are gone quiet. */
export async function saveXpRegularly(now = Date.now()): Promise<void> {
  if (now - lastSave < SAVE_EVERY_MS) return;
  lastSave = now;
  await flushXp();
  for (const [key, entry] of entries) {
    if (!entry.dirty && now - entry.usedAt > FORGET_AFTER_MS) entries.delete(key);
  }
}

/** Without this, the next save would bring back data that was just deleted. */
export function forgetServerXp(guildId: string): void {
  for (const [key, entry] of entries) if (entry.guildId === guildId) entries.delete(key);
}

/** A member joined again or left. Their XP stays as it is. */
export async function setInServer(guildId: string, userId: string, inServer: boolean): Promise<void> {
  const entry = entries.get(keyOf(guildId, userId));
  if (entry) entry.inServer = inServer;
  await flushXp();
  await MemberLevelModel.updateOne({ guildId, userId }, { $set: { inServer } });
}

/** 1 for the member with the most XP. */
export async function rankOf(guildId: string, xp: number): Promise<number> {
  await flushXp();
  return (await MemberLevelModel.countDocuments({ guildId, inServer: true, xp: { $gt: xp } })) + 1;
}

export async function topMembers(
  guildId: string,
  skip: number,
  limit: number
): Promise<{ members: MemberLevelDoc[]; total: number }> {
  await flushXp();
  const filter = { guildId, inServer: true, xp: { $gt: 0 } };
  const [members, total] = await Promise.all([
    MemberLevelModel.find(filter).sort({ xp: -1, userId: 1 }).skip(skip).limit(limit).lean<MemberLevelDoc[]>(),
    MemberLevelModel.countDocuments(filter),
  ]);
  return { members, total };
}
