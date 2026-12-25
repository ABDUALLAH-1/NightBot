import type { Client, Guild, GuildMember, Invite } from 'discord.js';
import { InviteJoinModel, type InviteJoinDoc } from '../db/models/Events.js';
import type { GuildConfigDoc } from '../db/models/GuildConfig.js';
import { tr } from '../i18n/index.js';
import { getGuildConfig } from './guildConfigCache.js';
import { findUsedInvites, type KnownInvite, type UsedInvite } from './inviteDiff.js';
import { ALERT_COLORS, postAlert } from './securityAlerts.js';

const DAY_MS = 86_400_000;
/** After Discord refused the list of invites, for example because of a missing permission. */
const RETRY_MS = 10 * 60_000;
/** Uses seen but not matched to a join within this time belong to nobody. */
const UNMATCHED_MS = 30_000;

interface ServerInvites {
  known: Map<string, KnownInvite>;
  /** Uses that were seen while looking for somebody else, for people whose join is handled next. */
  unmatched: Array<UsedInvite & { at: number }>;
}

const servers = new Map<string, ServerInvites>();
const failedAt = new Map<string, number>();
const queues = new Map<string, Promise<unknown>>();

const isOn = (cfg: GuildConfigDoc) => Boolean(cfg.enabledPlugins?.['invite-tracker']);
const toKnown = (invite: Invite): KnownInvite => ({
  uses: invite.uses ?? 0,
  maxUses: invite.maxUses,
  inviterId: invite.inviterId,
});

async function fetchInvites(guild: Guild): Promise<Map<string, KnownInvite> | null> {
  try {
    const invites = await guild.invites.fetch({ cache: false });
    failedAt.delete(guild.id);
    return new Map([...invites.values()].map((invite) => [invite.code, toKnown(invite)]));
  } catch {
    failedAt.set(guild.id, Date.now());
    return null;
  }
}

/** One join after another per server, or two people would both be matched to the same use. */
function inTurn<T>(guildId: string, work: () => Promise<T>): Promise<T> {
  const turn = (queues.get(guildId) ?? Promise.resolve()).then(work, work);
  queues.set(guildId, turn);
  void turn.finally(() => queues.get(guildId) === turn && queues.delete(guildId)).catch(() => null);
  return turn;
}

async function findInvite(guild: Guild): Promise<UsedInvite | null> {
  const server = servers.get(guild.id);
  const now = Date.now();
  if (server) {
    server.unmatched = server.unmatched.filter((u) => now - u.at < UNMATCHED_MS);
    const waiting = server.unmatched.shift();
    if (waiting) return waiting;
  }
  const after = await fetchInvites(guild);
  if (!after) return null;
  servers.set(guild.id, { known: after, unmatched: [] });
  // The first look at a server has nothing to compare with.
  if (!server) return null;
  const [mine, ...others] = findUsedInvites(server.known, after, now);
  servers.get(guild.id)!.unmatched = others.map((u) => ({ ...u, at: now }));
  return mine ?? (guild.vanityURLCode ? { code: guild.vanityURLCode, inviterId: null } : null);
}

/** Notes which invite a new member used. It gives no credit yet (see `creditInvite`). */
export async function noteInvite(member: GuildMember, cfg: GuildConfigDoc): Promise<void> {
  if (!isOn(cfg) || member.user.bot) return;
  const { guild } = member;
  const invite = await inTurn(guild.id, () => findInvite(guild));
  await InviteJoinModel.updateOne(
    { guildId: guild.id, userId: member.id },
    {
      $set: {
        inviterId: invite?.inviterId ?? null,
        code: invite?.code ?? null,
        status: 'waiting',
        joinedAt: new Date(),
      },
    },
    { upsert: true }
  );
}

/**
 * Makes NightBot read the counts anew. Needed whenever joins went by without being looked up, or the next
 * member would be credited to one of those invites: in a Raid, and after losing the connection to Discord.
 */
export function forgetInviteCounts(guildId?: string): void {
  if (guildId) servers.delete(guildId);
  else servers.clear();
}

export interface InviteInfo {
  code: string | null;
  inviterId: string | null;
  inviterName: string | null;
  /** Invite Credits of the inviter, with this one. */
  credits: number;
}

const creditsOf = (guildId: string, inviterId: string) =>
  InviteJoinModel.countDocuments({ guildId, inviterId, status: 'counted' });

/** The member is in for good, after Join Verification if it is on: decides whether the invite counts. */
export async function creditInvite(member: GuildMember, cfg: GuildConfigDoc): Promise<InviteInfo | null> {
  if (!isOn(cfg) || member.user.bot) return null;
  const { guild, user } = member;
  const who = { guildId: guild.id, userId: member.id };
  const doc = await InviteJoinModel.findOne({ ...who, status: 'waiting' }).lean<InviteJoinDoc | null>();
  if (!doc) return null;

  const { inviterId, code } = doc;
  const ageDays = Math.floor((doc.joinedAt.getTime() - user.createdTimestamp) / DAY_MS);
  const isFake = inviterId === member.id || ageDays < cfg.inviteTracker.minAccountDays;
  await InviteJoinModel.updateOne(who, { $set: { status: isFake ? 'fake' : 'counted' } });

  const inviter = inviterId ? await guild.client.users.fetch(inviterId).catch(() => null) : null;
  const credits = inviterId ? await creditsOf(guild.id, inviterId) : 0;
  await postAlert(guild, cfg.inviteTracker.logChannelId, {
    title: tr(cfg, 'New member'),
    description: [
      tr(cfg, '**User:** <@{user}> ({username})', { user: member.id, username: user.username }),
      inviterId
        ? tr(cfg, '**Invited by:** <@{user}> with `{code}`', { user: inviterId, code: code ?? '?' })
        : code
          ? tr(cfg, '**Joined with:** the address of the server (`{code}`)', { code })
          : tr(cfg, '**Invited by:** NightBot could not tell.'),
      isFake
        ? inviterId === member.id
          ? tr(cfg, 'This does not count, because they invited themselves.')
          : tr(cfg, 'This does not count, because the account is only {days} days old.', { days: ageDays })
        : inviterId && tr(cfg, '**Invites of <@{user}>:** {count}', { user: inviterId, count: credits }),
    ]
      .filter(Boolean)
      .join('\n'),
    color: isFake ? ALERT_COLORS.warning : ALERT_COLORS.ok,
  });
  return { code, inviterId, inviterName: inviter?.username ?? null, credits };
}

/** Takes the credit away, whether the member left, was kicked, or was part of a Raid. */
export async function endInvite(guildId: string, userId: string): Promise<void> {
  await InviteJoinModel.updateOne({ guildId, userId }, { $set: { status: 'left' } });
}

export interface InviteStats {
  counted: number;
  left: number;
  fake: number;
}

export async function inviteStats(guildId: string, inviterId: string): Promise<InviteStats> {
  const groups = await InviteJoinModel.aggregate<{ _id: InviteJoinDoc['status']; count: number }>([
    { $match: { guildId, inviterId } },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);
  const count = (status: InviteJoinDoc['status']) => groups.find((g) => g._id === status)?.count ?? 0;
  return { counted: count('counted'), left: count('left'), fake: count('fake') };
}

export async function topInviters(
  guildId: string,
  limit: number
): Promise<Array<{ inviterId: string; count: number }>> {
  const groups = await InviteJoinModel.aggregate<{ _id: string; count: number }>([
    { $match: { guildId, status: 'counted', inviterId: { $ne: null } } },
    { $group: { _id: '$inviterId', count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
    { $limit: limit },
  ]);
  return groups.map(({ _id, count }) => ({ inviterId: _id, count }));
}

export function onInviteCreated(invite: Invite): void {
  servers.get(invite.guild?.id ?? '')?.known.set(invite.code, toKnown(invite));
}

export function onInviteDeleted(invite: Invite): void {
  const known = servers.get(invite.guild?.id ?? '')?.known.get(invite.code);
  // Kept for a moment: if this was its last use, the member is joining right now.
  if (known) known.deletedAt = Date.now();
}

/** Reads the counts of servers that turned the plugin on, so the very next join can be compared. */
export async function prepareInvites(client: Client, now = Date.now()): Promise<void> {
  for (const guild of client.guilds.cache.values()) {
    if (!isOn(await getGuildConfig(guild.id))) {
      servers.delete(guild.id);
      continue;
    }
    if (!guild.available || servers.has(guild.id) || now - (failedAt.get(guild.id) ?? 0) < RETRY_MS) continue;
    await inTurn(guild.id, async () => {
      if (servers.has(guild.id)) return;
      const known = await fetchInvites(guild);
      if (known) servers.set(guild.id, { known, unmatched: [] });
    });
  }
}
