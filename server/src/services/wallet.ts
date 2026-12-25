import { MAX_COINS } from '@nightbot/shared';
import { WalletModel, type WalletDoc } from '../db/models/Economy.js';

const SAVE_EVERY_MS = 30_000;
const DAY_MS = 86_400_000;

/** Coins from chatting that are not saved yet, by guild and member. */
const pending = new Map<string, { guildId: string; userId: string; coins: number }>();
/** When each member last earned from a message. */
const lastMessageAt = new Map<string, number>();
const keyOf = (guildId: string, userId: string) => `${guildId}:${userId}`;

/** Coins for a message. Returns what was earned, 0 while the member still has to wait. */
export function earnMessageCoins(
  guildId: string,
  userId: string,
  amount: number,
  cooldownMs: number,
  now = Date.now()
): number {
  const key = keyOf(guildId, userId);
  if (now - (lastMessageAt.get(key) ?? -Infinity) < cooldownMs) return 0;
  lastMessageAt.set(key, now);
  const entry = pending.get(key) ?? { guildId, userId, coins: 0 };
  entry.coins += amount;
  pending.set(key, entry);
  return amount;
}

let saving: Promise<void> | null = null;

async function save(): Promise<void> {
  const changed = [...pending.values()];
  if (changed.length === 0) return;
  pending.clear();
  try {
    await WalletModel.bulkWrite(
      changed.map(({ guildId, userId, coins }) => ({
        updateOne: { filter: { guildId, userId }, update: { $inc: { coins } }, upsert: true },
      })),
      { ordered: false }
    );
  } catch (err) {
    // Added back to whatever was earned in the meantime.
    for (const entry of changed) {
      const key = keyOf(entry.guildId, entry.userId);
      const newer = pending.get(key);
      pending.set(key, { ...entry, coins: entry.coins + (newer?.coins ?? 0) });
    }
    throw err;
  }
}

/** Saves what was earned. Done before every read or spend, so the database has the whole balance. */
export async function flushCoins(): Promise<void> {
  while (saving) await saving.catch(() => undefined);
  saving = save();
  try {
    await saving;
  } finally {
    saving = null;
  }
}

let lastSave = 0;

export async function saveCoinsRegularly(now = Date.now()): Promise<void> {
  if (now - lastSave < SAVE_EVERY_MS) return;
  lastSave = now;
  await flushCoins();
  for (const [key, at] of lastMessageAt) if (now - at > DAY_MS / 24) lastMessageAt.delete(key);
}

export function forgetServerCoins(guildId: string): void {
  for (const [key, entry] of pending) if (entry.guildId === guildId) pending.delete(key);
}

export async function balanceOf(guildId: string, userId: string): Promise<number> {
  await flushCoins();
  const doc = await WalletModel.findOne({ guildId, userId }).lean<WalletDoc | null>();
  return doc?.coins ?? 0;
}

/** The member must have a wallet before a conditional update can match it. */
const ensureWallet = (guildId: string, userId: string) =>
  WalletModel.updateOne({ guildId, userId }, { $setOnInsert: { coins: 0 } }, { upsert: true });

export async function addCoins(guildId: string, userId: string, amount: number): Promise<void> {
  await WalletModel.updateOne({ guildId, userId }, { $inc: { coins: amount } }, { upsert: true });
}

/** Takes Coins only if the member has them, in one step, so they cannot be spent twice. */
export async function spendCoins(guildId: string, userId: string, amount: number): Promise<boolean> {
  await flushCoins();
  const done = await WalletModel.updateOne({ guildId, userId, coins: { $gte: amount } }, { $inc: { coins: -amount } });
  return done.modifiedCount === 1;
}

/** For staff: sets the balance worked out from the current one. */
export async function editCoins(guildId: string, userId: string, edit: (coins: number) => number): Promise<number> {
  const coins = Math.min(MAX_COINS, Math.max(0, Math.floor(edit(await balanceOf(guildId, userId)))));
  await WalletModel.updateOne({ guildId, userId }, { $set: { coins } }, { upsert: true });
  return coins;
}

/** Takes back what a deleted message earned. Never below zero. */
export async function takeBackCoins(guildId: string, userId: string, amount: number): Promise<void> {
  await editCoins(guildId, userId, (now) => now - amount);
}

/** Once every 24 hours. Returns when the next one is due, or null when it was paid now. */
export async function claimDaily(
  guildId: string,
  userId: string,
  amount: number,
  now = Date.now()
): Promise<Date | null> {
  await ensureWallet(guildId, userId);
  const done = await WalletModel.updateOne(
    { guildId, userId, $or: [{ lastDailyAt: null }, { lastDailyAt: { $lte: new Date(now - DAY_MS) } }] },
    { $inc: { coins: amount }, $set: { lastDailyAt: new Date(now) } }
  );
  if (done.modifiedCount === 1) return null;
  const doc = await WalletModel.findOne({ guildId, userId }).lean<WalletDoc | null>();
  return new Date((doc?.lastDailyAt?.getTime() ?? now) + DAY_MS);
}

/** Pays for a level once, however often the member reaches it. */
export async function payLevel(guildId: string, userId: string, level: number, amount: number): Promise<void> {
  await ensureWallet(guildId, userId);
  await WalletModel.updateOne(
    { guildId, userId, paidLevel: { $lt: level } },
    { $inc: { coins: amount }, $set: { paidLevel: level } }
  );
}

export async function richest(guildId: string, limit: number): Promise<WalletDoc[]> {
  await flushCoins();
  return WalletModel.find({ guildId, coins: { $gt: 0 } })
    .sort({ coins: -1, userId: 1 })
    .limit(limit)
    .lean<WalletDoc[]>();
}
