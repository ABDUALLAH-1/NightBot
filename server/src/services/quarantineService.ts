import { PermissionFlagsBits, type Guild, type GuildMember, type Role } from 'discord.js';
import type { GuildConfigDoc } from '../db/models/GuildConfig.js';
import { QuarantineModel, type QuarantineDoc } from '../db/models/Security.js';
import { ScheduledTaskModel } from '../db/models/System.js';
import { tr } from '../i18n/index.js';
import { createModCase } from './caseService.js';

const DAY_MS = 86_400_000;
/** Discord allows 28 days at most; the last minute is for the way there. */
const TIMEOUT_MS = 28 * DAY_MS - 60_000;
const RENEW_AFTER_MS = 27 * DAY_MS;

type Config = Pick<GuildConfigDoc, 'core'>;

/** Who releases a member. Their own rank decides which roles they may give back. */
export interface QuarantineActor {
  id: string;
  isOwner: boolean;
  isAdmin: boolean;
  highestPosition: number;
}

export type QuarantineResult =
  /** `held` is false when a role NightBot cannot touch still gives the member power. */
  | { ok: true; caseNumber: number; held: boolean; stuckRoles: string[] }
  | { ok: false; error: 'owner' | 'bot' | 'already' | 'refused' };

export type ReleaseResult =
  | { ok: true; caseNumber: number; inServer: boolean }
  | { ok: false; error: 'not_quarantined' | 'owner_only' | 'self' | 'refused' }
  | { ok: false; error: 'role'; roleName: string };

const isDangerous = (role: Role) =>
  role.permissions.has(PermissionFlagsBits.Administrator) || role.permissions.has(PermissionFlagsBits.ManageGuild);

const scheduleRenewal = (guildId: string, userId: string) =>
  ScheduledTaskModel.create({
    kind: 'quarantine_renew',
    guildId,
    targetId: userId,
    executeAt: new Date(Date.now() + RENEW_AFTER_MS),
  });

const cancelRenewal = (guildId: string, userId: string) =>
  ScheduledTaskModel.updateMany(
    { kind: 'quarantine_renew', guildId, targetId: userId, status: 'pending' },
    { $set: { status: 'cancelled' } }
  );

/**
 * Holds a member: remembers their roles, takes them away, and times them out (docs/adr/0003).
 * The roles are saved before anything is taken away, so a crash cannot lose them.
 */
export async function quarantineMember(input: {
  guild: Guild;
  cfg: Config;
  member: GuildMember;
  moderatorId: string;
  reason: string;
  source: QuarantineDoc['source'];
}): Promise<QuarantineResult> {
  const { guild, cfg, member, moderatorId, reason, source } = input;
  if (member.id === guild.ownerId) return { ok: false, error: 'owner' };
  if (member.user.bot) return { ok: false, error: 'bot' };

  const botTop = guild.members.me?.roles.highest.position ?? 0;
  const roles = [...member.roles.cache.values()].filter((r) => r.id !== guild.id);
  const removable = roles.filter((r) => !r.managed && r.position < botTop);
  const kept = roles.filter((r) => !removable.includes(r));

  const who = { guildId: guild.id, userId: member.id, active: true };
  const before = await QuarantineModel.findOneAndUpdate(
    who,
    { $setOnInsert: { reason, moderatorId, source }, $addToSet: { roleIds: { $each: removable.map((r) => r.id) } } },
    { upsert: true, returnDocument: 'before' }
  ).lean<QuarantineDoc | null>();

  const tag = tr(cfg, 'Quarantine');
  const tookRoles =
    removable.length === 0 ||
    (await member.roles
      .set(
        kept.map((r) => r.id),
        tag
      )
      .then(() => true)
      .catch(() => false));
  const timedOut = await member
    .timeout(TIMEOUT_MS, tag)
    .then(() => true)
    .catch(() => false);

  if (before) return { ok: false, error: 'already' };
  if (!timedOut && (!tookRoles || removable.length === 0)) {
    await QuarantineModel.deleteOne(who);
    return { ok: false, error: 'refused' };
  }

  await scheduleRenewal(guild.id, member.id);
  const created = await createModCase({
    guildId: guild.id,
    action: 'quarantine',
    targetId: member.id,
    moderatorId,
    reason,
    automatic: source === 'antinuke',
  });
  const stuckRoles = (tookRoles ? kept : roles).filter(isDangerous).map((r) => r.name);
  return { ok: true, caseNumber: created.caseNumber, held: timedOut && stuckRoles.length === 0, stuckRoles };
}

export async function releaseMember(input: {
  guild: Guild;
  cfg: Config;
  userId: string;
  actor: QuarantineActor;
}): Promise<ReleaseResult> {
  const { guild, cfg, userId, actor } = input;
  const who = { guildId: guild.id, userId, active: true };
  const doc = await QuarantineModel.findOne(who).lean<QuarantineDoc | null>();
  if (!doc) return { ok: false, error: 'not_quarantined' };
  if (actor.id === userId) return { ok: false, error: 'self' };
  // Otherwise two hacked admins could simply release each other.
  if (doc.source === 'antinuke' && !actor.isOwner) return { ok: false, error: 'owner_only' };

  const botTop = guild.members.me?.roles.highest.position ?? 0;
  const roles = doc.roleIds
    .map((id) => guild.roles.cache.get(id))
    .filter((r): r is Role => Boolean(r && !r.managed && r.position < botTop));
  const tooHigh = actor.isOwner
    ? undefined
    : roles.find((r) => r.position >= actor.highestPosition || (isDangerous(r) && !actor.isAdmin));
  if (tooHigh) return { ok: false, error: 'role', roleName: tooHigh.name };

  const member = await guild.members.fetch(userId).catch(() => null);
  if (member) {
    const tag = tr(cfg, 'Released from quarantine');
    try {
      if (roles.length > 0)
        await member.roles.add(
          roles.map((r) => r.id),
          tag
        );
      await member.timeout(null, tag);
    } catch {
      return { ok: false, error: 'refused' };
    }
  }

  await QuarantineModel.updateOne(who, { $set: { active: false, releasedBy: actor.id, releasedAt: new Date() } });
  await cancelRenewal(guild.id, userId);
  const created = await createModCase({
    guildId: guild.id,
    action: 'unquarantine',
    targetId: userId,
    moderatorId: actor.id,
    reason: tr(cfg, 'Released from quarantine'),
  });
  return { ok: true, caseNumber: created.caseNumber, inServer: Boolean(member) };
}

/** Leaving and rejoining does not end a Quarantine. Returns true when the member is still held. */
export async function holdIfQuarantined(member: GuildMember, cfg: Config): Promise<boolean> {
  const doc = await QuarantineModel.findOne({ guildId: member.guild.id, userId: member.id, active: true }).lean();
  if (!doc) return false;
  await member.timeout(TIMEOUT_MS, tr(cfg, 'Quarantine')).catch(() => null);
  return true;
}

export async function isQuarantined(guildId: string, userId: string): Promise<boolean> {
  return Boolean(await QuarantineModel.findOne({ guildId, userId, active: true }).lean());
}

/** Runs before the timeout ends, as long as nobody released the member. */
export async function renewQuarantine(guild: Guild, userId: string, cfg: Config): Promise<void> {
  if (!(await isQuarantined(guild.id, userId))) return;
  const member = await guild.members.fetch(userId).catch(() => null);
  await member?.timeout(TIMEOUT_MS, tr(cfg, 'Quarantine')).catch(() => null);
  await scheduleRenewal(guild.id, userId);
}
