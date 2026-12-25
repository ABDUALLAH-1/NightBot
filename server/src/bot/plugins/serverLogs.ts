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
import { isTemporaryVoice } from '../../services/tempVoice.js';
import { tr, trDuration, type BotText, type HasLanguage } from '../../i18n/index.js';
import { safeListener } from '../safeListener.js';
import {
  describeChannelChanges,
  describeMemberChanges,
  describeRoleChanges,
  describeServerChanges,
  type LogChange,
} from './logChanges.js';
import { emitGuildLog } from './logging.js';
import { wasRemovedByRaid } from './raid.js';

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

async function post(
  guild: Guild | null | undefined,
  eventKey: LoggingEventKey,
  build: (cfg: HasLanguage) => ServerLog
): Promise<void> {
  if (!guild) return;
  const cfg = await getGuildConfig(guild.id);
  const event = cfg.logging?.events?.[eventKey];
  if (!cfg.enabledPlugins?.logging || !event?.enabled) return;

  const log = build(cfg);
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
      entry?.executorId && tr(cfg, '**By:** <@{user}>', { user: entry.executorId }),
      entry?.reason && tr(cfg, '**Reason:** {reason}', { reason: entry.reason }),
    ]
      .filter(Boolean)
      .join('\n'),
    sourceChannelId: log.sourceChannelId,
    memberRoleIds: log.memberRoleIds,
  });
}

const CHANNEL_KINDS: Partial<Record<ChannelType, BotText>> = {
  [ChannelType.GuildText]: 'Text',
  [ChannelType.GuildVoice]: 'Voice',
  [ChannelType.GuildCategory]: 'Category',
  [ChannelType.GuildAnnouncement]: 'Announcement',
  [ChannelType.GuildStageVoice]: 'Stage',
  [ChannelType.GuildForum]: 'Forum',
  [ChannelType.GuildMedia]: 'Media',
};
const channelKind = (cfg: HasLanguage, channel: GuildChannel) => tr(cfg, CHANNEL_KINDS[channel.type] ?? 'Channel');

const date = (cfg: HasLanguage, ms: number | null) => (ms ? `<t:${Math.floor(ms / 1000)}:f>` : tr(cfg, 'Unknown'));

const DISCORD_AUTOMOD_ACTIONS: Partial<Record<AutoModerationActionType, BotText>> = {
  [AutoModerationActionType.BlockMessage]: 'Message blocked',
  [AutoModerationActionType.Timeout]: 'Member timed out',
  [AutoModerationActionType.BlockMemberInteraction]: 'Member blocked from chatting',
};

/** Log events about the server itself. Message, join/leave, ban and voice logs live in wireEvents. */
export function wireServerLogs(client: Client): void {
  client.on(
    Events.ChannelCreate,
    safeListener('ChannelCreate', async (ch) => {
      if (isTemporaryVoice(ch)) return;
      await post(ch.guild, 'channelCreate', (cfg) => ({
        title: tr(cfg, 'Channel Created'),
        lines: [`<#${ch.id}> (**${ch.name}**)`, tr(cfg, '**Type:** {type}', { type: channelKind(cfg, ch) })],
        actor: { actions: [AuditLogEvent.ChannelCreate], targetId: ch.id },
      }));
    })
  );
  client.on(
    Events.ChannelDelete,
    safeListener('ChannelDelete', async (ch) => {
      if (ch.isDMBased() || isTemporaryVoice(ch)) return;
      await post(ch.guild, 'channelDelete', (cfg) => ({
        title: tr(cfg, 'Channel Deleted'),
        lines: [`**#${ch.name}** (\`${ch.id}\`)`, tr(cfg, '**Type:** {type}', { type: channelKind(cfg, ch) })],
        actor: { actions: [AuditLogEvent.ChannelDelete], targetId: ch.id },
      }));
    })
  );
  client.on(
    Events.ChannelUpdate,
    safeListener('ChannelUpdate', async (before, after) => {
      if (before.isDMBased() || after.isDMBased() || isTemporaryVoice(after)) return;
      // Live Counters change their name all day long.
      const { voice } = await getGuildConfig(after.guild.id);
      if (voice?.counters.some((c) => c.channelId === after.id)) return;
      await post(after.guild, 'channelUpdate', (cfg) => ({
        title: tr(cfg, 'Channel Updated'),
        lines: [`<#${after.id}>`],
        changes: describeChannelChanges(cfg, before, after),
        actor: {
          actions: [
            AuditLogEvent.ChannelUpdate,
            AuditLogEvent.ChannelOverwriteCreate,
            AuditLogEvent.ChannelOverwriteUpdate,
            AuditLogEvent.ChannelOverwriteDelete,
          ],
          targetId: after.id,
        },
      }));
    })
  );

  client.on(
    Events.GuildRoleCreate,
    safeListener('GuildRoleCreate', (role) =>
      post(role.guild, 'roleCreate', (cfg) => ({
        title: tr(cfg, 'Role Created'),
        lines: [`<@&${role.id}> (**${role.name}**)`],
        actor: { actions: [AuditLogEvent.RoleCreate], targetId: role.id },
      }))
    )
  );
  client.on(
    Events.GuildRoleDelete,
    safeListener('GuildRoleDelete', (role) =>
      post(role.guild, 'roleDelete', (cfg) => ({
        title: tr(cfg, 'Role Deleted'),
        lines: [`**${role.name}** (\`${role.id}\`)`],
        actor: { actions: [AuditLogEvent.RoleDelete], targetId: role.id },
      }))
    )
  );
  client.on(
    Events.GuildRoleUpdate,
    safeListener('GuildRoleUpdate', (before, after) =>
      post(after.guild, 'roleUpdate', (cfg) => ({
        title: tr(cfg, 'Role Updated'),
        lines: [`<@&${after.id}>`],
        changes: describeRoleChanges(cfg, before, after),
        actor: { actions: [AuditLogEvent.RoleUpdate], targetId: after.id },
      }))
    )
  );

  client.on(
    Events.GuildMemberUpdate,
    safeListener('GuildMemberUpdate (log)', async (before, after) => {
      // Without the member's earlier state there is nothing to compare.
      if (before.partial) return;
      await post(after.guild, 'memberUpdate', (cfg) => ({
        title: tr(cfg, 'Member Updated'),
        lines: [`<@${after.id}>`],
        changes: describeMemberChanges(cfg, before as GuildMember, after),
        actor: { actions: [AuditLogEvent.MemberUpdate, AuditLogEvent.MemberRoleUpdate], targetId: after.id },
        memberRoleIds: [...after.roles.cache.keys()],
      }));
    })
  );
  client.on(
    Events.GuildAuditLogEntryCreate,
    safeListener('GuildAuditLogEntryCreate', async (entry, guild) => {
      const byAndWhy = (cfg: HasLanguage) => [
        entry.executorId && tr(cfg, '**By:** <@{user}>', { user: entry.executorId }),
        entry.reason && tr(cfg, '**Reason:** {reason}', { reason: entry.reason }),
      ];
      if (entry.action === AuditLogEvent.MemberKick) {
        if (wasRemovedByRaid(guild.id, entry.targetId)) return;
        await post(guild, 'memberKick', (cfg) => ({
          title: tr(cfg, 'Member Kicked'),
          lines: [`<@${entry.targetId}>`, ...byAndWhy(cfg)],
        }));
      } else if (entry.action === AuditLogEvent.MemberPrune) {
        const { removed, days } = entry.extra as unknown as { removed: number; days: number };
        await post(guild, 'memberPrune', (cfg) => ({
          title: tr(cfg, 'Members Pruned'),
          lines: [
            tr(cfg, '**{count}** members inactive for {days} days were removed', { count: removed, days }),
            ...byAndWhy(cfg),
          ],
        }));
      }
    })
  );

  client.on(
    Events.GuildUpdate,
    safeListener('GuildUpdate', (before, after) =>
      post(after, 'serverUpdate', (cfg) => ({
        title: tr(cfg, 'Server Updated'),
        lines: [],
        changes: describeServerChanges(cfg, before, after),
        actor: { actions: [AuditLogEvent.GuildUpdate], targetId: after.id },
      }))
    )
  );

  client.on(
    Events.GuildScheduledEventCreate,
    safeListener('GuildScheduledEventCreate', (ev) =>
      post(ev.guild, 'serverEventCreate', (cfg) => ({
        title: tr(cfg, 'Scheduled Event Created'),
        lines: [`**${ev.name}**`, tr(cfg, '**Starts:** {time}', { time: date(cfg, ev.scheduledStartTimestamp) })],
        actor: { actions: [AuditLogEvent.GuildScheduledEventCreate], targetId: ev.id },
      }))
    )
  );
  client.on(
    Events.GuildScheduledEventUpdate,
    safeListener('GuildScheduledEventUpdate', (before, after) => {
      const renamed = before?.name && before.name !== after.name;
      return post(after.guild, 'serverEventUpdate', (cfg) => ({
        title: tr(cfg, 'Scheduled Event Updated'),
        lines: [
          renamed ? `**${before.name}** → **${after.name}**` : `**${after.name}**`,
          tr(cfg, '**Starts:** {time}', { time: date(cfg, after.scheduledStartTimestamp) }),
        ],
        actor: { actions: [AuditLogEvent.GuildScheduledEventUpdate], targetId: after.id },
      }));
    })
  );
  client.on(
    Events.GuildScheduledEventDelete,
    safeListener('GuildScheduledEventDelete', (ev) =>
      post(ev.guild, 'serverEventDelete', (cfg) => ({
        title: tr(cfg, 'Scheduled Event Deleted'),
        lines: [`**${ev.name ?? ev.id}**`],
        actor: { actions: [AuditLogEvent.GuildScheduledEventDelete], targetId: ev.id },
      }))
    )
  );

  client.on(
    Events.GuildEmojiCreate,
    safeListener('GuildEmojiCreate', (emoji) =>
      post(emoji.guild, 'emojiCreate', (cfg) => ({
        title: tr(cfg, 'Emoji Added'),
        lines: [`${emoji.toString()} \`:${emoji.name}:\``],
        actor: { actions: [AuditLogEvent.EmojiCreate], targetId: emoji.id },
      }))
    )
  );
  client.on(
    Events.GuildEmojiDelete,
    safeListener('GuildEmojiDelete', (emoji) =>
      post(emoji.guild, 'emojiDelete', (cfg) => ({
        title: tr(cfg, 'Emoji Removed'),
        lines: [`\`:${emoji.name}:\``],
        actor: { actions: [AuditLogEvent.EmojiDelete], targetId: emoji.id },
      }))
    )
  );
  client.on(
    Events.GuildEmojiUpdate,
    safeListener('GuildEmojiUpdate', async (before, after) => {
      if (before.name === after.name) return;
      await post(after.guild, 'emojiUpdate', (cfg) => ({
        title: tr(cfg, 'Emoji Renamed'),
        lines: [`${after.toString()} \`:${before.name}:\` → \`:${after.name}:\``],
        actor: { actions: [AuditLogEvent.EmojiUpdate], targetId: after.id },
      }));
    })
  );
  client.on(
    Events.GuildStickerCreate,
    safeListener('GuildStickerCreate', (sticker) =>
      post(sticker.guild, 'stickerCreate', (cfg) => ({
        title: tr(cfg, 'Sticker Added'),
        lines: [`**${sticker.name}**`],
        actor: { actions: [AuditLogEvent.StickerCreate], targetId: sticker.id },
      }))
    )
  );
  client.on(
    Events.GuildStickerDelete,
    safeListener('GuildStickerDelete', (sticker) =>
      post(sticker.guild, 'stickerDelete', (cfg) => ({
        title: tr(cfg, 'Sticker Removed'),
        lines: [`**${sticker.name}**`],
        actor: { actions: [AuditLogEvent.StickerDelete], targetId: sticker.id },
      }))
    )
  );
  client.on(
    Events.GuildStickerUpdate,
    safeListener('GuildStickerUpdate', (before, after) =>
      post(after.guild, 'stickerUpdate', (cfg) => ({
        title: tr(cfg, 'Sticker Updated'),
        lines: [before.name === after.name ? `**${after.name}**` : `**${before.name}** → **${after.name}**`],
        actor: { actions: [AuditLogEvent.StickerUpdate], targetId: after.id },
      }))
    )
  );

  client.on(
    Events.InviteCreate,
    safeListener('InviteCreate', (invite) =>
      post(client.guilds.cache.get(invite.guild?.id ?? ''), 'inviteCreate', (cfg) => ({
        title: tr(cfg, 'Invite Created'),
        lines: [
          tr(cfg, '**Code:** `{code}`', { code: invite.code }),
          invite.channelId && tr(cfg, '**Channel:** <#{channel}>', { channel: invite.channelId }),
          invite.inviterId && tr(cfg, '**By:** <@{user}>', { user: invite.inviterId }),
          tr(cfg, '**Uses:** {uses}', { uses: invite.maxUses || tr(cfg, 'unlimited') }),
          tr(cfg, '**Expires:** {when}', {
            when: invite.maxAge
              ? tr(cfg, 'after {time}', { time: trDuration(cfg, invite.maxAge * 1000) })
              : tr(cfg, 'never'),
          }),
        ],
        sourceChannelId: invite.channelId ?? undefined,
      }))
    )
  );
  client.on(
    Events.InviteDelete,
    safeListener('InviteDelete', (invite) =>
      post(client.guilds.cache.get(invite.guild?.id ?? ''), 'inviteDelete', (cfg) => ({
        title: tr(cfg, 'Invite Deleted'),
        lines: [
          tr(cfg, '**Code:** `{code}`', { code: invite.code }),
          invite.channelId && tr(cfg, '**Channel:** <#{channel}>', { channel: invite.channelId }),
        ],
        sourceChannelId: invite.channelId ?? undefined,
      }))
    )
  );

  client.on(
    Events.AutoModerationRuleCreate,
    safeListener('AutoModerationRuleCreate', (rule) =>
      post(rule.guild, 'discordAutomodRuleCreate', (cfg) => ({
        title: tr(cfg, 'Discord AutoMod Rule Created'),
        lines: [`**${rule.name}**`],
        actor: { actions: [AuditLogEvent.AutoModerationRuleCreate], targetId: rule.id },
      }))
    )
  );
  client.on(
    Events.AutoModerationRuleUpdate,
    safeListener('AutoModerationRuleUpdate', (before, after) =>
      post(after.guild, 'discordAutomodRuleUpdate', (cfg) => ({
        title: tr(cfg, 'Discord AutoMod Rule Updated'),
        lines: [
          before && before.name !== after.name ? `**${before.name}** → **${after.name}**` : `**${after.name}**`,
          before && before.enabled !== after.enabled && tr(cfg, after.enabled ? '**Now on**' : '**Now off**'),
        ],
        actor: { actions: [AuditLogEvent.AutoModerationRuleUpdate], targetId: after.id },
      }))
    )
  );
  client.on(
    Events.AutoModerationRuleDelete,
    safeListener('AutoModerationRuleDelete', (rule) =>
      post(rule.guild, 'discordAutomodRuleDelete', (cfg) => ({
        title: tr(cfg, 'Discord AutoMod Rule Deleted'),
        lines: [`**${rule.name}**`],
        actor: { actions: [AuditLogEvent.AutoModerationRuleDelete], targetId: rule.id },
      }))
    )
  );
  client.on(
    Events.AutoModerationActionExecution,
    safeListener('AutoModerationActionExecution', async (ex) => {
      // One message can trigger several actions; the alert is only Discord's own notice about it.
      if (ex.action.type === AutoModerationActionType.SendAlertMessage) return;
      await post(ex.guild, 'discordAutomodActionExecution', (cfg) => ({
        title: tr(cfg, 'Discord AutoMod Triggered'),
        lines: [
          tr(cfg, '**User:** <@{user}>', { user: ex.userId }),
          ex.channelId && tr(cfg, '**Channel:** <#{channel}>', { channel: ex.channelId }),
          tr(cfg, '**Action:** {action}', { action: tr(cfg, DISCORD_AUTOMOD_ACTIONS[ex.action.type] ?? 'Unknown') }),
          ex.matchedKeyword && tr(cfg, '**Matched:** ||{word}||', { word: ex.matchedKeyword }),
        ],
        sourceChannelId: ex.channelId ?? undefined,
      }));
    })
  );
}
