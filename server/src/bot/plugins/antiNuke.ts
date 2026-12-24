import { AuditLogEvent, type Guild, type GuildAuditLogsEntry } from 'discord.js';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { tr, trDuration, type BotText } from '../../i18n/index.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { quarantineMember } from '../../services/quarantineService.js';
import { alertOwner, postSecurityAlert, type SecurityAlert } from '../../services/securityAlerts.js';
import { ActionLimiter, type CountedAction } from './actionLimiter.js';

export type DestructiveAction = 'channel' | 'role' | 'ban' | 'kick' | 'webhook';

const WATCHED: Partial<Record<AuditLogEvent, DestructiveAction>> = {
  [AuditLogEvent.ChannelDelete]: 'channel',
  [AuditLogEvent.RoleDelete]: 'role',
  [AuditLogEvent.MemberBanAdd]: 'ban',
  [AuditLogEvent.MemberKick]: 'kick',
  [AuditLogEvent.MemberPrune]: 'kick',
  [AuditLogEvent.WebhookCreate]: 'webhook',
  [AuditLogEvent.WebhookUpdate]: 'webhook',
  [AuditLogEvent.WebhookDelete]: 'webhook',
};

const LABELS: Record<DestructiveAction, BotText> = {
  channel: 'Channels deleted: {count}',
  role: 'Roles deleted: {count}',
  ban: 'Bans: {count}',
  kick: 'Kicks: {count}',
  webhook: 'Webhook changes: {count}',
};

/** The audit log lists actions a little late, so the tail of a nuke must not raise a second alarm. */
const SETTLE_MS = 60_000;

const limiter = new ActionLimiter<DestructiveAction>();
const handled = new Map<string, number>();

function summarize(cfg: GuildConfigDoc, actions: Array<CountedAction<DestructiveAction>>): string {
  const totals = new Map<DestructiveAction, number>();
  for (const a of actions) totals.set(a.kind, (totals.get(a.kind) ?? 0) + a.count);
  return [...totals].map(([kind, count]) => `• ${tr(cfg, LABELS[kind], { count })}`).join('\n');
}

/** Stops the person and says how that went. */
async function stopPerson(guild: Guild, cfg: GuildConfigDoc, userId: string): Promise<{ text: string; ok: boolean }> {
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) return { ok: true, text: tr(cfg, 'They are not in the server any more.') };

  if (member.user.bot) {
    // Discord does not let anyone take away the role a bot came with (docs/adr/0003).
    const kicked = await member
      .kick(tr(cfg, 'Anti-nuke'))
      .then(() => true)
      .catch(() => false);
    if (kicked) return { ok: true, text: tr(cfg, 'NightBot kicked this bot. Add it again only if you trust it.') };
  } else {
    const result = await quarantineMember({
      guild,
      cfg,
      member,
      moderatorId: guild.client.user!.id,
      reason: tr(cfg, 'Anti-nuke: too many destructive actions'),
      source: 'antinuke',
    });
    if (result.ok && result.held) {
      return {
        ok: true,
        text: tr(cfg, 'They are in quarantine (Case #{number}). Only the server owner can release them.', {
          number: result.caseNumber,
        }),
      };
    }
    if (!result.ok && result.error === 'already') {
      return { ok: true, text: tr(cfg, 'They were already in quarantine.') };
    }
  }
  return {
    ok: false,
    text: tr(
      cfg,
      '**NightBot could not stop them**, because its role is not above theirs. Take away their roles yourself now, then move the NightBot role to the top of the role list.'
    ),
  };
}

/**
 * Counts a destructive action. Called for Discord's audit log, and for bans, kicks and role deletions
 * someone makes through NightBot: the audit log would only name NightBot for those.
 */
export async function countDestructiveAction(
  guild: Guild,
  userId: string,
  kind: DestructiveAction,
  count = 1
): Promise<void> {
  if (count < 1 || userId === guild.ownerId || userId === guild.client.user?.id) return;
  const cfg = await getGuildConfig(guild.id);
  if (!cfg.enabledPlugins?.security || !cfg.antiNuke.enabled) return;
  const { limit, trustedLimit, trustedUsers, windowSec } = cfg.antiNuke;

  const person = `${guild.id}:${userId}`;
  const actions = limiter.record(person, kind, count, windowSec * 1000);
  const total = actions.reduce((sum, a) => sum + a.count, 0);
  if (total < (trustedUsers.includes(userId) ? trustedLimit : limit)) return;
  if (Date.now() - (handled.get(person) ?? 0) < SETTLE_MS) return;
  handled.set(person, Date.now());
  limiter.forget(person);

  const outcome = await stopPerson(guild, cfg, userId);
  const alert: SecurityAlert = {
    title: tr(cfg, 'Anti-nuke alarm in {server}', { server: guild.name }),
    description: [
      tr(cfg, '<@{user}> (`{user}`) reached the limit: {total} destructive actions within {time}.', {
        user: userId,
        total,
        time: trDuration(cfg, windowSec * 1000),
      }),
      summarize(cfg, actions),
      '',
      outcome.text,
    ].join('\n'),
    urgent: true,
  };
  await Promise.all([alertOwner(guild, alert), postSecurityAlert(guild, cfg, alert)]);
}

export async function watchAuditLog(entry: GuildAuditLogsEntry, guild: Guild): Promise<void> {
  const kind = WATCHED[entry.action];
  if (!kind || !entry.executorId) return;
  const pruned = entry.action === AuditLogEvent.MemberPrune;
  const count = pruned ? Number((entry.extra as unknown as { removed?: number } | null)?.removed ?? 1) : 1;
  await countDestructiveAction(guild, entry.executorId, kind, count);
}

export function pruneAntiNuke(now = Date.now()): void {
  limiter.prune(10 * 60_000, now);
  for (const [person, at] of handled) if (now - at > SETTLE_MS) handled.delete(person);
}
