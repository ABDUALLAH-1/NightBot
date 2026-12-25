import type { ShopItem } from '@nightbot/shared';
import type { Client, Guild, GuildMember } from 'discord.js';
import { PurchaseModel, type PurchaseDoc } from '../db/models/Economy.js';
import { reactionRoleBlockReason } from '../bot/plugins/reactionRoles.js';
import { addCoins, spendCoins } from './wallet.js';

const HOUR_MS = 3_600_000;

export type BuyResult = 'bought' | 'unsafe' | 'owned' | 'poor' | 'failed';

export async function buyRole(
  member: GuildMember,
  item: ShopItem,
  reason: string,
  now = Date.now()
): Promise<BuyResult> {
  const { guild } = member;
  const role = item.roleId ? guild.roles.cache.get(item.roleId) : undefined;
  if (!role || reactionRoleBlockReason(guild, role)) return 'unsafe';
  if (member.roles.cache.has(role.id)) return 'owned';
  if (!(await spendCoins(guild.id, member.id, item.price))) return 'poor';
  const given = await member.roles
    .add(role.id, reason)
    .then(() => true)
    .catch(() => false);
  if (!given) {
    await addCoins(guild.id, member.id, item.price);
    return 'failed';
  }
  const endsAt = item.hours ? new Date(now + item.hours * HOUR_MS) : null;
  await PurchaseModel.updateOne(
    { guildId: guild.id, userId: member.id, roleId: role.id },
    { $set: { endsAt } },
    { upsert: true }
  );
  return 'bought';
}

/** Gives back what a member had bought before they left. */
export async function restorePurchases(member: GuildMember, reason: string, now = Date.now()): Promise<void> {
  const bought = await PurchaseModel.find({ guildId: member.guild.id, userId: member.id }).lean<PurchaseDoc[]>();
  const roleIds = bought
    .filter((p) => !p.endsAt || p.endsAt.getTime() > now)
    .map((p) => p.roleId)
    .filter((id) => {
      const role = member.guild.roles.cache.get(id);
      return role && !reactionRoleBlockReason(member.guild, role);
    });
  if (roleIds.length > 0) await member.roles.add(roleIds, reason).catch(() => null);
}

/** True when the role is gone from the member, or there is nothing left to take it from. */
async function takeRole(guild: Guild, userId: string, roleId: string): Promise<boolean> {
  if (!guild.roles.cache.has(roleId)) return true;
  const member = await guild.members
    .fetch(userId)
    .catch((err: { code?: number }) => (err?.code === 10007 ? null : err));
  if (!member) return true;
  if (member instanceof Error || !('roles' in member)) return false;
  return (member as GuildMember).roles
    .remove(roleId)
    .then(() => true)
    .catch(() => false);
}

let lastRun = 0;

/** Called often by the scheduler; once a minute takes away the roles whose time is over. */
export async function endExpiredPurchases(client: Client, now = Date.now()): Promise<void> {
  if (now - lastRun < 60_000) return;
  lastRun = now;
  const due = await PurchaseModel.find({ endsAt: { $ne: null, $lte: new Date(now) } })
    .limit(100)
    .lean<PurchaseDoc[]>();
  for (const { guildId, userId, roleId } of due) {
    const guild = client.guilds.cache.get(guildId);
    // Not reachable now: kept, and tried again later.
    if (!guild?.available) continue;
    if (await takeRole(guild, userId, roleId)) await PurchaseModel.deleteOne({ guildId, userId, roleId });
  }
}
