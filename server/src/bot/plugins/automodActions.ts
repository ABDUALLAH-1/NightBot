import { AUTOMOD_FILTERS, type AutomodFilterKey } from '@nightbot/shared';
import { AuditLogEvent, type Message, type PartialMessage, type TextChannel } from 'discord.js';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { AutomodInfractionModel } from '../../db/models/Moderation.js';
import { findRecentAuditEntry } from '../../services/auditLog.js';
import { createModCase } from '../../services/caseService.js';
import { isOwnDeletion, markOwnDeletion } from '../../services/ownDeletions.js';
import { applyAutomaticPunishment } from '../../services/punishmentService.js';
import { resolveVariables } from '../../services/variableEngine.js';
import { buildNightEmbed, isMemberMod } from '../commands/helpers.js';
import {
  evaluateAutomodMessage,
  evaluateGhostMention,
  type AutomodHit,
  type AutomodRuntimeState,
} from './automodEngine.js';
import { emitGuildLog, resolveLogChannelId } from './logging.js';
import { tr, trText, type BotText, type HasLanguage } from '../../i18n/index.js';

const STATE_MAX_AGE_MS = 10 * 60_000;
const WARNING_VISIBLE_MS = 10_000;
const MOD_DELETE_WINDOW_MS = 5 * 60_000;

export const automodState: AutomodRuntimeState = {
  userMessageTimestamps: new Map(),
  recentChannelMessages: new Map(),
};

/** Drops spam-tracking entries older than 10 minutes so the maps cannot grow forever. */
export function pruneAutomodState(state: AutomodRuntimeState, now = Date.now()): void {
  for (const [key, stamps] of state.userMessageTimestamps) {
    const fresh = stamps.filter((t) => now - t < STATE_MAX_AGE_MS);
    if (fresh.length === 0) state.userMessageTimestamps.delete(key);
    else if (fresh.length !== stamps.length) state.userMessageTimestamps.set(key, fresh);
  }
  for (const [key, msgs] of state.recentChannelMessages) {
    const fresh = msgs.filter((m) => now - m.ts < STATE_MAX_AGE_MS);
    if (fresh.length === 0) state.recentChannelMessages.delete(key);
    else if (fresh.length !== msgs.length) state.recentChannelMessages.set(key, fresh);
  }
}

const ACTION_NAMES: Record<AutomodHit['action'], BotText> = {
  delete: 'Message deleted',
  warn: 'Member warned',
  delete_warn: 'Message deleted, member warned',
};

const filterName = (cfg: HasLanguage, key: AutomodFilterKey) =>
  tr(cfg, AUTOMOD_FILTERS.find((f) => f.key === key)?.label ?? 'Automod');

async function sendWarning(message: Message, cfg: GuildConfigDoc, hit: AutomodHit): Promise<void> {
  const guild = message.guild!;
  const template = cfg.automod.filters[hit.filterKey]?.customWarningMessage?.trim();
  const custom = template
    ? (
        await resolveVariables(template, {
          scope: 'message_builder',
          guild: { id: guild.id, name: guild.name, memberCount: guild.memberCount },
          user: { id: message.author.id, username: message.author.username },
        })
      ).text
    : null;

  if (custom) {
    const notice = await (message.channel as TextChannel)
      .send({ content: custom, allowedMentions: { users: [message.author.id] } })
      .catch(() => null);
    if (notice) setTimeout(() => void notice.delete().catch(() => null), WARNING_VISIBLE_MS).unref?.();
  }
  if (cfg.automod.dmOnWarn) {
    await message.author
      .send(
        custom ??
          tr(cfg, 'Automod notice in **{name}**: {reason}', { name: guild.name, reason: trText(cfg, hit.reason) })
      )
      .catch(() => null);
  }
}

async function punishRepeatOffender(message: Message, cfg: GuildConfigDoc): Promise<void> {
  const ro = cfg.automod.repeatOffender;
  if (!ro.enabled) return;
  const who = { guildId: message.guild!.id, userId: message.author.id };
  if ((await AutomodInfractionModel.countDocuments(who)) < ro.maxViolations) return;
  await applyAutomaticPunishment({
    guild: message.guild!,
    targetId: message.author.id,
    action: ro.action,
    durationMs: ro.durationMs ?? 300_000,
    reason: tr(cfg, 'Automod: repeated violations'),
  });
  // Reset the counter so the next single violation doesn't punish again immediately.
  await AutomodInfractionModel.deleteMany(who).catch(() => null);
}

async function logHit(message: Message, cfg: GuildConfigDoc, hit: AutomodHit): Promise<void> {
  const guild = message.guild!;
  const title = tr(cfg, 'Automod Triggered ({filter})', { filter: filterName(cfg, hit.filterKey) });
  const description = tr(
    cfg,
    '**User:** <@{user}>\n**Channel:** <#{channel}>\n**Action:** {action}\n**Reason:** {reason}',
    {
      user: message.author.id,
      channel: message.channel.id,
      action: tr(cfg, ACTION_NAMES[hit.action]),
      reason: trText(cfg, hit.reason),
    }
  );

  const automodLogId = cfg.automod.filters[hit.filterKey]?.logChannelId || cfg.automod.logChannelId;
  if (automodLogId) {
    const ch = await guild.channels.fetch(automodLogId).catch(() => null);
    if (ch?.isTextBased() && !ch.isDMBased()) {
      await ch.send({ embeds: [buildNightEmbed(title, description, '#f5a524')] }).catch(() => null);
    }
  }
  const loggingId = resolveLogChannelId(cfg, 'discordAutomodActionExecution', message.channel.id);
  if (loggingId === automodLogId) return;
  await emitGuildLog({
    guild,
    cfg,
    eventKey: 'discordAutomodActionExecution',
    sourceChannelId: message.channel.id,
    title,
    description,
  });
}

/** Deletes, warns, escalates and logs. Returns true when the filter removes the message. */
export async function enforceAutomodHit(message: Message, cfg: GuildConfigDoc, hit: AutomodHit): Promise<boolean> {
  const deletes = hit.action === 'delete' || hit.action === 'delete_warn';
  if (deletes && message.deletable) {
    markOwnDeletion(message.id);
    await message.delete().catch(() => null);
  }

  if (hit.action === 'warn' || hit.action === 'delete_warn') {
    const who = { guildId: message.guild!.id, userId: message.author.id };
    await AutomodInfractionModel.create({ ...who, filterKey: hit.filterKey }).catch(() => null);
    await createModCase({
      guildId: who.guildId,
      action: 'warn',
      targetId: who.userId,
      moderatorId: message.client.user.id,
      reason: `[${filterName(cfg, hit.filterKey)}] ${trText(cfg, hit.reason)}`,
      automatic: true,
    });
    await sendWarning(message, cfg, hit);
    await punishRepeatOffender(message, cfg);
  }

  await logHit(message, cfg, hit);
  return deletes;
}

export async function runAutomodOnMessage(message: Message, cfg: GuildConfigDoc): Promise<boolean> {
  if (!message.guild || message.author.bot || !message.member || !cfg.enabledPlugins?.automod) return false;
  const attachments = [...message.attachments.values()];

  const hit = evaluateAutomodMessage(
    {
      guildId: message.guild.id,
      channelId: message.channel.id,
      parentId: 'parentId' in message.channel ? message.channel.parentId : null,
      authorId: message.author.id,
      memberRoleIds: [...message.member.roles.cache.keys()],
      isBot: message.author.bot,
      isModeratorOrAdmin: isMemberMod(message.member, cfg),
      content: message.content,
      attachmentCount: attachments.length,
      imageAttachmentCount: attachments.filter((a) => (a.contentType ?? '').startsWith('image/')).length,
      attachmentFilenames: attachments.map((a) => a.name ?? ''),
      stickerCount: message.stickers.size,
      mentionCount: message.mentions.users.size + message.mentions.roles.size,
      mentionedUserIds: [...message.mentions.users.keys()],
      mentionedRoleIds: [...message.mentions.roles.keys()],
      pollTexts: message.poll
        ? [message.poll.question.text ?? '', ...message.poll.answers.map((a) => a.text ?? '')]
        : [],
      timestampMs: Date.now(),
    },
    { ...cfg.automod, enabled: true },
    automodState
  );
  return hit ? enforceAutomodHit(message, cfg, hit) : false;
}

/** Discord never says who deleted a message; the audit log only lists deletions by someone else. */
async function wasDeletedByModerator(message: Message): Promise<boolean> {
  const entry = await findRecentAuditEntry(
    message.guild!,
    [AuditLogEvent.MessageDelete],
    (e) =>
      e.targetId === message.author.id &&
      (e.extra as unknown as { channel?: { id: string } } | null)?.channel?.id === message.channel.id,
    // Several deletions in a row are added to the first entry, which keeps its original time.
    MOD_DELETE_WINDOW_MS
  );
  return entry !== null;
}

export async function runGhostMentionCheck(message: Message | PartialMessage, cfg: GuildConfigDoc): Promise<void> {
  // A message NightBot never saw has no mentions to look at.
  if (message.partial || !message.guild || !cfg.enabledPlugins?.automod || isOwnDeletion(message.id)) return;
  const member = message.member ?? (await message.guild.members.fetch(message.author.id).catch(() => null));
  if (!member) return;

  const hit = evaluateGhostMention(
    {
      channelId: message.channel.id,
      parentId: 'parentId' in message.channel ? message.channel.parentId : null,
      authorId: message.author.id,
      memberRoleIds: [...member.roles.cache.keys()],
      isBot: message.author.bot,
      isModeratorOrAdmin: isMemberMod(member, cfg),
      mentionedUserIds: message.mentions.users.filter((u) => !u.bot).map((u) => u.id),
      mentionedRoleIds: [...message.mentions.roles.keys()],
      createdAtMs: message.createdTimestamp,
      deletedAtMs: Date.now(),
    },
    cfg.automod
  );
  if (!hit || (await wasDeletedByModerator(message))) return;
  await enforceAutomodHit(message, cfg, hit);
}
