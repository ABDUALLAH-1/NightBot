import {
  AuditLogEvent,
  AutoModerationActionType,
  ChannelType,
  Events,
  type Client,
  type Guild,
  type GuildChannel,
  type GuildMember,
} from 'discord.js';
import type { LoggingEventKey } from '@nightbot/shared';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { findRecentAuditEntry } from '../../services/auditLog.js';
import { safeListener } from '../safeListener.js';
import {
  describeChannelChanges,
  describeMemberChanges,
  describeRoleChanges,
  describeServerChanges,
  type LogChange,
} from './logChanges.js';
import { emitGuildLog } from './logging.js';

interface ServerLog {
  title: string;
  /** Lines of the log entry; empty ones are dropped. */
  lines: Array<string | false | null | undefined>;
  /** For updates: what changed. Nothing is posted when staff switched off every kind that did. */
  changes?: LogChange[];
  /** Where to look for who did it. */
  actor?: { actions: AuditLogEvent[]; targetId: string };
  sourceChannelId?: string;
  memberRoleIds?: string[];
}

async function post(guild: Guild | null | undefined, eventKey: LoggingEventKey, log: ServerLog): Promise<void> {
  if (!guild) return;
  const cfg = await getGuildConfig(guild.id);
  const event = cfg.logging?.events?.[eventKey];
  if (!cfg.enabledPlugins?.logging || !event?.enabled) return;

  const changes = log.changes?.filter((c) => !event.disabledSubEvents?.includes(c.id));
  if (changes && changes.length === 0) return;

  const entry = log.actor
    ? await findRecentAuditEntry(guild, log.actor.actions, (e) => e.targetId === log.actor!.targetId)
    : null;

  await emitGuildLog({
    guild,
    cfg,
    eventKey,
    title: log.title,
    description: [
      ...log.lines,
      ...(changes ?? []).map((c) => c.text),
      entry?.executorId && `**By:** <@${entry.executorId}>`,
      entry?.reason && `**Reason:** ${entry.reason}`,
    ]
      .filter(Boolean)
      .join('\n'),
    sourceChannelId: log.sourceChannelId,
    memberRoleIds: log.memberRoleIds,
  });
}

function channelKind(channel: GuildChannel): string {
  return (ChannelType[channel.type] ?? 'Channel').replace(/^Guild/, '');
}

const date = (ms: number | null) => (ms ? `<t:${Math.floor(ms / 1000)}:f>` : 'unknown');

/** Log events about the server itself. Message, join/leave, ban and voice logs live in wireEvents. */
export function wireServerLogs(client: Client): void {
  client.on(
    Events.ChannelCreate,
    safeListener('ChannelCreate', (ch) =>
      post(ch.guild, 'channelCreate', {
        title: 'Channel Created',
        lines: [`<#${ch.id}> (**${ch.name}**)`, `**Type:** ${channelKind(ch)}`],
        actor: { actions: [AuditLogEvent.ChannelCreate], targetId: ch.id },
      })
    )
  );
  client.on(
    Events.ChannelDelete,
    safeListener('ChannelDelete', async (ch) => {
      if (ch.isDMBased()) return;
      await post(ch.guild, 'channelDelete', {
        title: 'Channel Deleted',
        lines: [`**#${ch.name}** (\`${ch.id}\`)`, `**Type:** ${channelKind(ch)}`],
        actor: { actions: [AuditLogEvent.ChannelDelete], targetId: ch.id },
      });
    })
  );
  client.on(
    Events.ChannelUpdate,
    safeListener('ChannelUpdate', async (before, after) => {
      if (before.isDMBased() || after.isDMBased()) return;
      await post(after.guild, 'channelUpdate', {
        title: 'Channel Updated',
        lines: [`<#${after.id}>`],
        changes: describeChannelChanges(before, after),
        actor: {
          actions: [
            AuditLogEvent.ChannelUpdate,
            AuditLogEvent.ChannelOverwriteCreate,
            AuditLogEvent.ChannelOverwriteUpdate,
            AuditLogEvent.ChannelOverwriteDelete,
          ],
          targetId: after.id,
        },
      });
    })
  );

  client.on(
    Events.GuildRoleCreate,
    safeListener('GuildRoleCreate', (role) =>
      post(role.guild, 'roleCreate', {
        title: 'Role Created',
        lines: [`<@&${role.id}> (**${role.name}**)`],
        actor: { actions: [AuditLogEvent.RoleCreate], targetId: role.id },
      })
    )
  );
  client.on(
    Events.GuildRoleDelete,
    safeListener('GuildRoleDelete', (role) =>
      post(role.guild, 'roleDelete', {
        title: 'Role Deleted',
        lines: [`**${role.name}** (\`${role.id}\`)`],
        actor: { actions: [AuditLogEvent.RoleDelete], targetId: role.id },
      })
    )
  );
  client.on(
    Events.GuildRoleUpdate,
    safeListener('GuildRoleUpdate', (before, after) =>
      post(after.guild, 'roleUpdate', {
        title: 'Role Updated',
        lines: [`<@&${after.id}>`],
        changes: describeRoleChanges(before, after),
        actor: { actions: [AuditLogEvent.RoleUpdate], targetId: after.id },
      })
    )
  );

  client.on(
    Events.GuildMemberUpdate,
    safeListener('GuildMemberUpdate (log)', async (before, after) => {
      // Without the member's earlier state there is nothing to compare.
      if (before.partial) return;
      await post(after.guild, 'memberUpdate', {
        title: 'Member Updated',
        lines: [`<@${after.id}>`],
        changes: describeMemberChanges(before as GuildMember, after),
        actor: { actions: [AuditLogEvent.MemberUpdate, AuditLogEvent.MemberRoleUpdate], targetId: after.id },
        memberRoleIds: [...after.roles.cache.keys()],
      });
    })
  );
  client.on(
    Events.GuildAuditLogEntryCreate,
    safeListener('GuildAuditLogEntryCreate', async (entry, guild) => {
      const by = entry.executorId && `**By:** <@${entry.executorId}>`;
      const reason = entry.reason && `**Reason:** ${entry.reason}`;
      if (entry.action === AuditLogEvent.MemberKick) {
        await post(guild, 'memberKick', { title: 'Member Kicked', lines: [`<@${entry.targetId}>`, by, reason] });
      } else if (entry.action === AuditLogEvent.MemberPrune) {
        const { removed, days } = entry.extra as unknown as { removed: number; days: number };
        await post(guild, 'memberPrune', {
          title: 'Members Pruned',
          lines: [`**${removed}** members inactive for ${days} days were removed`, by, reason],
        });
      }
    })
  );

  client.on(
    Events.GuildUpdate,
    safeListener('GuildUpdate', (before, after) =>
      post(after, 'serverUpdate', {
        title: 'Server Updated',
        lines: [],
        changes: describeServerChanges(before, after),
        actor: { actions: [AuditLogEvent.GuildUpdate], targetId: after.id },
      })
    )
  );

  client.on(
    Events.GuildScheduledEventCreate,
    safeListener('GuildScheduledEventCreate', (ev) =>
      post(ev.guild, 'serverEventCreate', {
        title: 'Scheduled Event Created',
        lines: [`**${ev.name}**`, `**Starts:** ${date(ev.scheduledStartTimestamp)}`],
        actor: { actions: [AuditLogEvent.GuildScheduledEventCreate], targetId: ev.id },
      })
    )
  );
  client.on(
    Events.GuildScheduledEventUpdate,
    safeListener('GuildScheduledEventUpdate', (before, after) => {
      const renamed = before?.name && before.name !== after.name;
      return post(after.guild, 'serverEventUpdate', {
        title: 'Scheduled Event Updated',
        lines: [
          renamed ? `**${before.name}** → **${after.name}**` : `**${after.name}**`,
          `**Starts:** ${date(after.scheduledStartTimestamp)}`,
        ],
        actor: { actions: [AuditLogEvent.GuildScheduledEventUpdate], targetId: after.id },
      });
    })
  );
  client.on(
    Events.GuildScheduledEventDelete,
    safeListener('GuildScheduledEventDelete', (ev) =>
      post(ev.guild, 'serverEventDelete', {
        title: 'Scheduled Event Deleted',
        lines: [`**${ev.name ?? ev.id}**`],
        actor: { actions: [AuditLogEvent.GuildScheduledEventDelete], targetId: ev.id },
      })
    )
  );

  client.on(
    Events.GuildEmojiCreate,
    safeListener('GuildEmojiCreate', (emoji) =>
      post(emoji.guild, 'emojiCreate', {
        title: 'Emoji Added',
        lines: [`${emoji.toString()} \`:${emoji.name}:\``],
        actor: { actions: [AuditLogEvent.EmojiCreate], targetId: emoji.id },
      })
    )
  );
  client.on(
    Events.GuildEmojiDelete,
    safeListener('GuildEmojiDelete', (emoji) =>
      post(emoji.guild, 'emojiDelete', {
        title: 'Emoji Removed',
        lines: [`\`:${emoji.name}:\``],
        actor: { actions: [AuditLogEvent.EmojiDelete], targetId: emoji.id },
      })
    )
  );
  client.on(
    Events.GuildEmojiUpdate,
    safeListener('GuildEmojiUpdate', async (before, after) => {
      if (before.name === after.name) return;
      await post(after.guild, 'emojiUpdate', {
        title: 'Emoji Renamed',
        lines: [`${after.toString()} \`:${before.name}:\` → \`:${after.name}:\``],
        actor: { actions: [AuditLogEvent.EmojiUpdate], targetId: after.id },
      });
    })
  );
  client.on(
    Events.GuildStickerCreate,
    safeListener('GuildStickerCreate', (sticker) =>
      post(sticker.guild, 'stickerCreate', {
        title: 'Sticker Added',
        lines: [`**${sticker.name}**`],
        actor: { actions: [AuditLogEvent.StickerCreate], targetId: sticker.id },
      })
    )
  );
  client.on(
    Events.GuildStickerDelete,
    safeListener('GuildStickerDelete', (sticker) =>
      post(sticker.guild, 'stickerDelete', {
        title: 'Sticker Removed',
        lines: [`**${sticker.name}**`],
        actor: { actions: [AuditLogEvent.StickerDelete], targetId: sticker.id },
      })
    )
  );
  client.on(
    Events.GuildStickerUpdate,
    safeListener('GuildStickerUpdate', (before, after) =>
      post(after.guild, 'stickerUpdate', {
        title: 'Sticker Updated',
        lines: [before.name === after.name ? `**${after.name}**` : `**${before.name}** → **${after.name}**`],
        actor: { actions: [AuditLogEvent.StickerUpdate], targetId: after.id },
      })
    )
  );

  client.on(
    Events.InviteCreate,
    safeListener('InviteCreate', (invite) =>
      post(client.guilds.cache.get(invite.guild?.id ?? ''), 'inviteCreate', {
        title: 'Invite Created',
        lines: [
          `**Code:** \`${invite.code}\``,
          invite.channelId && `**Channel:** <#${invite.channelId}>`,
          invite.inviterId && `**By:** <@${invite.inviterId}>`,
          `**Uses:** ${invite.maxUses || 'unlimited'}`,
          `**Expires:** ${invite.maxAge ? `after ${Math.round(invite.maxAge / 3600)} hours` : 'never'}`,
        ],
        sourceChannelId: invite.channelId ?? undefined,
      })
    )
  );
  client.on(
    Events.InviteDelete,
    safeListener('InviteDelete', (invite) =>
      post(client.guilds.cache.get(invite.guild?.id ?? ''), 'inviteDelete', {
        title: 'Invite Deleted',
        lines: [`**Code:** \`${invite.code}\``, invite.channelId && `**Channel:** <#${invite.channelId}>`],
        sourceChannelId: invite.channelId ?? undefined,
      })
    )
  );

  client.on(
    Events.AutoModerationRuleCreate,
    safeListener('AutoModerationRuleCreate', (rule) =>
      post(rule.guild, 'discordAutomodRuleCreate', {
        title: 'Discord AutoMod Rule Created',
        lines: [`**${rule.name}**`],
        actor: { actions: [AuditLogEvent.AutoModerationRuleCreate], targetId: rule.id },
      })
    )
  );
  client.on(
    Events.AutoModerationRuleUpdate,
    safeListener('AutoModerationRuleUpdate', (before, after) =>
      post(after.guild, 'discordAutomodRuleUpdate', {
        title: 'Discord AutoMod Rule Updated',
        lines: [
          before && before.name !== after.name ? `**${before.name}** → **${after.name}**` : `**${after.name}**`,
          before && before.enabled !== after.enabled && `**Now ${after.enabled ? 'on' : 'off'}**`,
        ],
        actor: { actions: [AuditLogEvent.AutoModerationRuleUpdate], targetId: after.id },
      })
    )
  );
  client.on(
    Events.AutoModerationRuleDelete,
    safeListener('AutoModerationRuleDelete', (rule) =>
      post(rule.guild, 'discordAutomodRuleDelete', {
        title: 'Discord AutoMod Rule Deleted',
        lines: [`**${rule.name}**`],
        actor: { actions: [AuditLogEvent.AutoModerationRuleDelete], targetId: rule.id },
      })
    )
  );
  client.on(
    Events.AutoModerationActionExecution,
    safeListener('AutoModerationActionExecution', async (ex) => {
      // One message can trigger several actions; the alert is only Discord's own notice about it.
      if (ex.action.type === AutoModerationActionType.SendAlertMessage) return;
      await post(ex.guild, 'discordAutomodActionExecution', {
        title: 'Discord AutoMod Triggered',
        lines: [
          `**User:** <@${ex.userId}>`,
          ex.channelId && `**Channel:** <#${ex.channelId}>`,
          `**Action:** ${AutoModerationActionType[ex.action.type]?.replace(/([a-z])([A-Z])/g, '$1 $2') ?? 'Unknown'}`,
          ex.matchedKeyword && `**Matched:** ||${ex.matchedKeyword}||`,
        ],
        sourceChannelId: ex.channelId ?? undefined,
      });
    })
  );
}
