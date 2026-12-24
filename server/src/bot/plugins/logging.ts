import {
  AttachmentBuilder,
  type Guild,
  type GuildMember,
  type Message,
  type PartialMessage,
  type TextChannel,
} from 'discord.js';
import type { LoggingEventKey } from '@nightbot/shared';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { MessageCacheModel } from '../../db/models/System.js';
import { buildNightEmbed } from '../commands/helpers.js';
import { tr } from '../../i18n/index.js';

const MESSAGE_LOG_EVENTS: LoggingEventKey[] = ['messageDelete', 'messageEdit', 'bulkMessageDelete'];

/** Message copies exist only so deleted and edited messages can be logged; without that they are never stored. */
export function shouldStoreMessages(cfg: GuildConfigDoc): boolean {
  if (!cfg.enabledPlugins?.logging) return false;
  return MESSAGE_LOG_EVENTS.some((key) => cfg.logging.events?.[key]?.enabled);
}

export async function cacheMessageSnapshot(message: Message, cfg: GuildConfigDoc): Promise<void> {
  if (!message.guild || message.author?.bot || !shouldStoreMessages(cfg)) return;
  await MessageCacheModel.findByIdAndUpdate(
    message.id,
    {
      _id: message.id,
      guildId: message.guild.id,
      channelId: message.channel.id,
      authorId: message.author.id,
      authorTag: message.author.username,
      authorBot: Boolean(message.author.bot),
      content: message.content ?? '',
      attachmentUrls: [...message.attachments.values()].map((a) => a.url),
      embedsCount: message.embeds.length,
    },
    { upsert: true }
  ).catch(() => null);
}

export function resolveLogChannelId(
  cfg: GuildConfigDoc,
  eventKey: LoggingEventKey,
  sourceChannelId?: string
): string | null {
  const log = cfg.logging;
  const evCfg = log.events?.[eventKey];
  if (!evCfg || !evCfg.enabled) return null;

  if (sourceChannelId && evCfg.ignoredChannels?.includes(sourceChannelId)) return null;
  if (sourceChannelId && log.ignoredChannels.includes(sourceChannelId)) return null;

  // Private channel routing isolates private channel activity from public logs
  if (sourceChannelId) {
    const privRule = log.privateChannelLogs.find((r) => r.privateChannels.includes(sourceChannelId));
    if (privRule) {
      return privRule.logChannelId;
    }
  }

  if (log.separateEvents && evCfg.channelId) {
    return evCfg.channelId;
  }
  return log.defaultChannelId || null;
}

/** Role ids for the "Ignored Roles" setting. */
export function roleIdsOf(member: GuildMember | null | undefined): string[] | undefined {
  return member ? [...member.roles.cache.keys()] : undefined;
}

export async function emitGuildLog(params: {
  guild: Guild;
  cfg: GuildConfigDoc;
  eventKey: LoggingEventKey;
  title: string;
  description: string;
  sourceChannelId?: string;
  memberRoleIds?: string[];
  attachmentText?: { filename: string; content: string };
}): Promise<void> {
  const { guild, cfg, eventKey, title, description, sourceChannelId, memberRoleIds, attachmentText } = params;
  if (!cfg.enabledPlugins?.logging) return;

  const evCfg = cfg.logging.events?.[eventKey];
  if (!evCfg?.enabled) return;

  if (memberRoleIds) {
    if (memberRoleIds.some((r) => cfg.logging.ignoredRoles.includes(r))) return;
    if (memberRoleIds.some((r) => evCfg.ignoredRoles?.includes(r))) return;
  }

  const targetChannelId = resolveLogChannelId(cfg, eventKey, sourceChannelId);
  if (!targetChannelId) return;

  const ch = await guild.channels.fetch(targetChannelId).catch(() => null);
  if (!ch || !ch.isTextBased() || ch.isDMBased()) return;

  const files = attachmentText
    ? [new AttachmentBuilder(Buffer.from(attachmentText.content, 'utf8'), { name: attachmentText.filename })]
    : undefined;

  if (cfg.logging.mode === 'compact') {
    const emoji = evCfg.compactEmoji || '📋';
    await (ch as TextChannel)
      .send({ content: `${emoji} **${title}** — ${description.replace(/\n+/g, ' | ').slice(0, 1800)}`, files })
      .catch(() => null);
    return;
  }

  const colorHex =
    evCfg.colorMode === 'random'
      ? `#${Math.floor(Math.random() * 0xffffff)
          .toString(16)
          .padStart(6, '0')}`
      : evCfg.colorMode === 'specific' && evCfg.embedColor
        ? evCfg.embedColor
        : '#3b82f6';

  await (ch as TextChannel).send({ embeds: [buildNightEmbed(title, description, colorHex)], files }).catch(() => null);
}

export function logCommandUse(use: {
  guild: Guild;
  cfg: GuildConfigDoc;
  member: GuildMember | null;
  userId: string;
  channelId: string;
  text: string;
}): Promise<void> {
  const shown = use.text.trim().replaceAll('`', "'").slice(0, 300);
  return emitGuildLog({
    guild: use.guild,
    cfg: use.cfg,
    eventKey: 'commandLogs',
    sourceChannelId: use.channelId,
    memberRoleIds: roleIdsOf(use.member),
    title: tr(use.cfg, 'Command Used'),
    description: tr(use.cfg, '**User:** <@{userId}>\n**Channel:** <#{channelId}>\n**Command:** `{shown}`', {
      userId: use.userId,
      channelId: use.channelId,
      shown,
    }),
  });
}

export async function handleLoggedMessageDelete(message: Message | PartialMessage, cfg: GuildConfigDoc): Promise<void> {
  if (!message.guild || message.author?.bot) return;
  const cached = await MessageCacheModel.findById(message.id).lean<{
    authorId?: string;
    authorTag?: string;
    content?: string;
    attachmentUrls?: string[];
  } | null>();

  // PluralKit / webhook proxy grace window check
  if (cfg.logging.pluralKitGraceMs > 0) {
    await new Promise((r) => setTimeout(r, Math.min(cfg.logging.pluralKitGraceMs, 3000)));
  }

  const authorId = message.author?.id ?? cached?.authorId ?? '0';
  const member = message.member ?? message.guild.members.cache.get(authorId);
  const content = message.content || cached?.content || tr(cfg, '[Unavailable / Uncached]');
  await emitGuildLog({
    guild: message.guild,
    cfg,
    eventKey: 'messageDelete',
    sourceChannelId: message.channel.id,
    memberRoleIds: roleIdsOf(member),
    title: tr(cfg, 'Message Deleted'),
    description: tr(cfg, '**Author:** <@{authorId}>\n**Channel:** <#{channel}>\n**Content:** {content}', {
      authorId,
      channel: message.channel.id,
      content: content.slice(0, 1500),
    }),
  });
}
