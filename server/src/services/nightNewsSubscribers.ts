import type { NightNewsAudience } from '@nightbot/shared';
import type { Guild, GuildMember } from 'discord.js';
import { reactionRoleBlockReason } from '../bot/plugins/reactionRoles.js';
import type { GuildConfigDoc } from '../db/models/GuildConfig.js';
import { DeliveryModel, SubscriberModel, type SubscriberDoc } from '../db/models/NightNews.js';
import { tr } from '../i18n/index.js';
import { isQuarantined } from './quarantineService.js';

type Config = Pick<GuildConfigDoc, 'core' | 'enabledPlugins' | 'nightNews'>;

/** The Subscriber Roles that still exist. */
export const subscriberRoles = (guild: Guild, cfg: Config): string[] =>
  cfg.nightNews.subscriberRoles.filter((id) => guild.roles.cache.has(id));

/** Only ever called for something the member did themselves (docs/adr/0005). */
async function remember(member: GuildMember, via: SubscriberDoc['via']): Promise<boolean> {
  const result = await SubscriberModel.updateOne(
    { guildId: member.guild.id, userId: member.id },
    { $setOnInsert: { via, since: new Date() } },
    { upsert: true }
  );
  return result.upsertedCount > 0;
}

export type SubscribeOutcome = 'done' | 'already' | 'off' | 'cannot_give';

/** Subscribes a member who asked for it. `chosen` picks between several Subscriber Roles. */
export async function subscribe(
  member: GuildMember,
  cfg: Config,
  via: SubscriberDoc['via'],
  chosen?: string[]
): Promise<SubscribeOutcome> {
  const { guild } = member;
  if (!cfg.enabledPlugins?.nightnews) return 'off';
  if (await isQuarantined(guild.id, member.id)) return 'cannot_give';

  const known = subscriberRoles(guild, cfg);
  const held = known.filter((id) => member.roles.cache.has(id));
  const wanted = chosen ? known.filter((id) => chosen.includes(id)) : held.length > 0 ? held : known;
  if (known.length > 0 && wanted.length === 0) return 'cannot_give';
  const add = wanted.filter((id) => !held.includes(id));
  const drop = held.filter((id) => !wanted.includes(id));
  if (add.some((id) => reactionRoleBlockReason(guild, guild.roles.cache.get(id)!))) return 'cannot_give';
  try {
    if (add.length > 0) await member.roles.add(add, tr(cfg, 'NightNews'));
    if (drop.length > 0) await member.roles.remove(drop, tr(cfg, 'NightNews'));
  } catch {
    return 'cannot_give';
  }
  const isNew = await remember(member, via);
  return isNew || add.length > 0 || drop.length > 0 ? 'done' : 'already';
}

/** Forgets the subscription, also for Issues that are being sent right now. */
export async function forgetSubscriber(guildId: string, userId: string): Promise<boolean> {
  const { deletedCount } = await SubscriberModel.deleteOne({ guildId, userId });
  await DeliveryModel.updateMany({ guildId, userId, state: 'waiting' }, { $set: { state: 'skipped', at: new Date() } });
  return deletedCount > 0;
}

/** Always works, also while the plugin is off. */
export async function unsubscribe(guild: Guild, userId: string, cfg: Config): Promise<boolean> {
  const had = await forgetSubscriber(guild.id, userId);
  const member = await guild.members.fetch(userId).catch(() => null);
  const held = subscriberRoles(guild, cfg).filter((id) => member?.roles.cache.has(id));
  if (held.length > 0) await member?.roles.remove(held, tr(cfg, 'NightNews')).catch(() => null);
  return had;
}

/** Whether an Issue without role choices would reach them. */
export async function isSubscribed(member: GuildMember, cfg: Config): Promise<boolean> {
  const doc = await SubscriberModel.findOne({
    guildId: member.guild.id,
    userId: member.id,
  }).lean<SubscriberDoc | null>();
  return Boolean(doc) && fitsAudience(member, { kind: 'all', requiredRoles: [], excludedRoles: [] }, cfg);
}

/**
 * A member picked a role in a Reaction Roles panel. `announced` lists the roles the panel says send DMs.
 * 'ask' means the panel did not say so, so the member still has to agree.
 */
export async function noteRolePicked(
  member: GuildMember,
  roleId: string,
  announced: string[],
  cfg: Config
): Promise<'subscribed' | 'ask' | 'other'> {
  if (!cfg.enabledPlugins?.nightnews || !cfg.nightNews.subscriberRoles.includes(roleId)) return 'other';
  if (!announced.includes(roleId)) return 'ask';
  await remember(member, 'reaction_roles');
  return 'subscribed';
}

/** A member gave back a role in a Reaction Roles panel. The last Subscriber Role ends the subscription. */
export async function noteRoleDropped(member: GuildMember, roleId: string, cfg: Config): Promise<void> {
  const roles = subscriberRoles(member.guild, cfg);
  if (!roles.includes(roleId)) return;
  // Discord updates `member` a moment later, so the dropped role may still be listed.
  if (roles.some((id) => id !== roleId && member.roles.cache.has(id))) return;
  await forgetSubscriber(member.guild.id, member.id);
}

/** Whether a Subscriber still holds a Subscriber Role, and the roles this Issue asks for. */
export function fitsAudience(member: GuildMember, audience: NightNewsAudience, cfg: Config): boolean {
  const has = (id: string) => member.roles.cache.has(id);
  const roles = subscriberRoles(member.guild, cfg);
  if (roles.length > 0 && !roles.some(has)) return false;
  if (audience.kind === 'roles' && !audience.requiredRoles.some(has)) return false;
  return !audience.excludedRoles.some(has);
}
