import crypto from 'node:crypto';
import { COMMAND_DURATION_BOUNDS, parseDuration, type DurationBounds } from '@nightbot/shared';
import type { Message, TextChannel } from 'discord.js';
import { MemberNoteModel, ModCaseModel } from '../../db/models/Moderation.js';
import { ScheduledTaskModel } from '../../db/models/System.js';
import { evaluateAutoPunish } from '../../services/autoPunishService.js';
import { applyAutomaticPunishment } from '../../services/punishmentService.js';
import {
  createModCase,
  editModCaseReason,
  getGuildModStats,
  resolvePresetReason,
  transferModCases,
  voidAllUserCases,
  voidModCase,
} from '../../services/caseService.js';
import { buildModlogsPage } from '../plugins/modlogPages.js';
import {
  buildNightEmbed,
  checkModerationTarget,
  isMemberAdmin,
  parseSnowflake,
  resolveGuildMember,
  type UnifiedCommandContext,
} from './helpers.js';
import { tr, trAction, trDuration, trText, yesNo, type BotText } from '../../i18n/index.js';
import { isQuarantined } from '../../services/quarantineService.js';
import { countDestructiveAction } from '../plugins/antiNuke.js';

export function extractModerationFlags(input: string): { silent: boolean; cleanInput: string } {
  const flagRegex = /(?:^|\s)(?:--|—)silent(?=\s|$)/gi;
  const silent = flagRegex.test(input);
  const cleanInput = input.replace(flagRegex, ' ').replace(/\s+/g, ' ').trim();
  return { silent, cleanInput };
}

export function resolveTargetFromMessageOrArg(params: {
  explicitUserArg: string | null;
  repliedAuthorId: string | null;
  replyToModerateEnabled: boolean;
  restArgs: string;
}): { targetUserId: string | null; remainingArgs: string } {
  if (params.explicitUserArg) {
    const parsed = parseSnowflake(params.explicitUserArg);
    if (parsed) {
      return { targetUserId: parsed, remainingArgs: params.restArgs.trim() };
    }
  }
  if (params.replyToModerateEnabled && params.repliedAuthorId) {
    return { targetUserId: params.repliedAuthorId, remainingArgs: params.restArgs.trim() };
  }
  return { targetUserId: null, remainingArgs: params.restArgs.trim() };
}

/** " for 2 hours", or nothing when there is no duration. */
function forTime(ctx: UnifiedCommandContext, durationMs: number | null): string {
  return durationMs ? tr(ctx.config, ' for {time}', { time: trDuration(ctx.config, durationMs) }) : '';
}

function parseLeadingDurationAndReason(
  ctx: UnifiedCommandContext,
  text: string,
  bounds: DurationBounds,
  explicitDuration?: string | null
): { durationMs: number | null; reasonText: string; error?: string } {
  const trimmed = text.trim();
  if (explicitDuration !== undefined) {
    const parsed = explicitDuration ? parseDuration(explicitDuration, bounds) : null;
    return { durationMs: parsed?.durationMs ?? null, reasonText: trimmed };
  }
  if (!trimmed) return { durationMs: null, reasonText: '' };

  const parsed = parseDuration(trimmed, bounds);
  if (!parsed) return { durationMs: null, reasonText: trimmed };
  if (parsed.error === 'TOO_SHORT' || parsed.error === 'TOO_LONG') {
    return {
      durationMs: null,
      reasonText: trimmed,
      error: tr(ctx.config, 'Duration must be between {time} and {time2}.', {
        time: trDuration(ctx.config, bounds.minMs),
        time2: trDuration(ctx.config, bounds.maxMs),
      }),
    };
  }
  return { durationMs: parsed.durationMs, reasonText: parsed.remainder.trim() };
}

/** The "NightBot is thinking..." reply of a slash command, which purge and clean must not delete. */
async function pendingReplyId(ctx: UnifiedCommandContext): Promise<string | null> {
  const reply = await ctx.interaction?.fetchReply().catch(() => null);
  return reply?.id ?? null;
}

async function runAutoPunishHook(ctx: UnifiedCommandContext, targetId: string) {
  if (!ctx.config.enabledPlugins?.['auto-punish']) return;
  const cases = await ModCaseModel.find({ guildId: ctx.guild.id, targetId })
    .select('action voided automatic createdAt')
    .lean();
  const evalRes = evaluateAutoPunish(ctx.config.autoPunish, cases as never[]);
  if (!evalRes) return;

  const { action, durationMs, reason } = evalRes.rule;
  await applyAutomaticPunishment({
    guild: ctx.guild,
    targetId,
    action,
    durationMs,
    reason: reason || tr(ctx.config, 'Auto Punish triggered ({score})', { score: evalRes.currentScore }),
  });
}

async function dmUserNotice(
  ctx: UnifiedCommandContext,
  targetId: string,
  action: string,
  reason: string,
  durationMs: number | null,
  silent: boolean
) {
  if (silent || !ctx.config.moderation.dmOnModAction) return;
  const user = await ctx.guild.client.users.fetch(targetId).catch(() => null);
  if (!user) return;
  const durStr = durationMs
    ? tr(ctx.config, '\n**Duration:** {time}', { time: trDuration(ctx.config, durationMs) })
    : '';
  const modStr = ctx.config.moderation.showModeratorInDm
    ? tr(ctx.config, '\n**Moderator:** {authorTag}', { authorTag: ctx.authorTag })
    : '';
  await user
    .send(
      tr(ctx.config, 'You received a **{action}** in **{name}**.\n**Reason:** {reason}{durStr}{modStr}', {
        action,
        name: ctx.guild.name,
        reason,
        durStr,
        modStr,
      })
    )
    .catch(() => null);
}

export async function sendModLogEntry(
  ctx: UnifiedCommandContext,
  caseNumber: number,
  action: string,
  targetId: string,
  reason: string,
  durationMs: number | null
) {
  const chId = ctx.config.moderation.modlogChannelId;
  if (!chId) return;
  const ch = await ctx.guild.channels.fetch(chId).catch(() => null);
  if (!ch || !ch.isTextBased() || ch.isDMBased()) return;

  const durText = durationMs ? ` (${trDuration(ctx.config, durationMs)})` : '';
  if (ctx.config.moderation.loggingMode === 'compact') {
    await ch
      .send(
        tr(
          ctx.config,
          '🛡️ **Case #{caseNumber}** | `{action}{durText}` | Target: <@{targetId}> (`{targetId}`) | Mod: <@{authorId}> | Reason: {reason}',
          { caseNumber, action: trAction(ctx.config, action), durText, targetId, authorId: ctx.authorId, reason }
        )
      )
      .catch(() => null);
  } else {
    await ch
      .send({
        embeds: [
          buildNightEmbed(
            tr(ctx.config, 'Case #{caseNumber} • {action}', { caseNumber, action: trAction(ctx.config, action) }),
            tr(
              ctx.config,
              '**User:** <@{targetId}> (`{targetId}`)\n**Moderator:** <@{authorId}>\n**Duration:** {value}\n**Reason:** {reason}',
              {
                targetId,
                authorId: ctx.authorId,
                value: durationMs ? trDuration(ctx.config, durationMs) : tr(ctx.config, 'Permanent / N/A'),
                reason,
              }
            )
          ),
        ],
      })
      .catch(() => null);
  }
}

/** A mute or unmute would replace the timeout that holds them. */
const QUARANTINED_HINT: BotText = 'This member is in quarantine. Use `quarantine release` to let them out.';

export async function executeModerationCommand(ctx: UnifiedCommandContext): Promise<boolean> {
  const { commandName, rawArgs, config, guild } = ctx;
  const { silent, cleanInput } = extractModerationFlags(rawArgs);
  const tokens = cleanInput.split(/\s+/).filter(Boolean);

  switch (commandName) {
    case 'warn': {
      const explicitFirst = parseSnowflake(tokens[0]) ? tokens[0] : null;
      const targetRes = resolveTargetFromMessageOrArg({
        explicitUserArg: explicitFirst,
        repliedAuthorId: ctx.repliedMessageAuthorId,
        replyToModerateEnabled: config.moderation.replyToModerate,
        restArgs: explicitFirst ? tokens.slice(1).join(' ') : cleanInput,
      });
      if (!targetRes.targetUserId) {
        await ctx.reply(tr(ctx.config, 'Specify a user to warn.'));
        return true;
      }
      {
        const targetMember = await guild.members.fetch(targetRes.targetUserId).catch(() => null);
        const blocked = checkModerationTarget(ctx.member, targetMember, targetRes.targetUserId);
        if (blocked) {
          await ctx.reply({ content: trText(ctx.config, blocked), ephemeral: true });
          return true;
        }
      }
      if (config.moderation.requireReasons && !targetRes.remainingArgs) {
        await ctx.reply(tr(ctx.config, 'A reason is required.'));
        return true;
      }
      const reason = resolvePresetReason(
        targetRes.remainingArgs,
        config.moderation.presetReasons,
        tr(ctx.config, 'No reason provided')
      );
      await dmUserNotice(ctx, targetRes.targetUserId, tr(ctx.config, 'Warning'), reason, null, silent);
      const created = await createModCase({
        guildId: guild.id,
        action: 'warn',
        targetId: targetRes.targetUserId,
        moderatorId: ctx.authorId,
        reason,
        points: config.autoPunish.pointValues.warn,
      });
      await sendModLogEntry(ctx, created.caseNumber, 'warn', targetRes.targetUserId, reason, null);
      await runAutoPunishHook(ctx, targetRes.targetUserId);
      const caseTxt = config.moderation.showCaseNumberOnConfirmation
        ? tr(ctx.config, ' (Case #{caseNumber})', { caseNumber: created.caseNumber })
        : '';
      const rsnTxt = config.moderation.showReasonOnConfirmation ? ` — ${reason}` : '';
      await ctx.reply({
        content: tr(ctx.config, 'Warned <@{targetUserId}>{caseTxt}{rsnTxt}.', {
          targetUserId: targetRes.targetUserId,
          caseTxt,
          rsnTxt,
        }),
        silent: silent || config.moderation.silentOnSuccess,
      });
      return true;
    }

    case 'mute': {
      const explicitFirst = parseSnowflake(tokens[0]) ? tokens[0] : null;
      const targetRes = resolveTargetFromMessageOrArg({
        explicitUserArg: explicitFirst,
        repliedAuthorId: ctx.repliedMessageAuthorId,
        replyToModerateEnabled: config.moderation.replyToModerate,
        restArgs: explicitFirst ? tokens.slice(1).join(' ') : cleanInput,
      });
      if (!targetRes.targetUserId) {
        await ctx.reply(tr(ctx.config, 'Specify a user to mute.'));
        return true;
      }
      const member = await guild.members.fetch(targetRes.targetUserId).catch(() => null);
      if (!member) {
        await ctx.reply(tr(ctx.config, 'Member not found in this server.'));
        return true;
      }
      {
        const blocked = checkModerationTarget(ctx.member, member, member.id);
        if (blocked) {
          await ctx.reply({ content: trText(ctx.config, blocked), ephemeral: true });
          return true;
        }
      }
      if (await isQuarantined(guild.id, member.id)) {
        await ctx.reply(tr(ctx.config, QUARANTINED_HINT));
        return true;
      }
      if (!member.moderatable && !member.manageable) {
        await ctx.reply(
          tr(ctx.config, 'NightBot cannot mute this member due to role hierarchy or missing permissions.')
        );
        return true;
      }
      const parsed = parseLeadingDurationAndReason(
        ctx,
        targetRes.remainingArgs,
        COMMAND_DURATION_BOUNDS.mute,
        ctx.explicitDuration
      );
      if (parsed.error) {
        await ctx.reply(parsed.error);
        return true;
      }
      const durationMs = parsed.durationMs ?? config.moderation.defaultMuteDurationMs ?? null;
      if (config.moderation.requireMuteDuration && !durationMs) {
        await ctx.reply(tr(ctx.config, 'A mute duration is required (e.g. `1h`).'));
        return true;
      }
      if (config.moderation.requireReasons && !parsed.reasonText) {
        await ctx.reply(tr(ctx.config, 'A reason is required.'));
        return true;
      }
      const reason = resolvePresetReason(
        parsed.reasonText,
        config.moderation.presetReasons,
        tr(ctx.config, 'No reason provided')
      );
      const savedRoles: string[] = [];
      if (config.moderation.useTimeoutsForMute && durationMs && durationMs <= 28 * 86_400_000) {
        await member.timeout(durationMs, reason).catch(() => null);
      } else if (config.moderation.mutedRoleId && guild.roles.cache.has(config.moderation.mutedRoleId)) {
        if (config.moderation.removeRolesOnMute) {
          for (const rid of member.roles.cache.keys()) {
            if (rid !== guild.id && rid !== config.moderation.mutedRoleId) savedRoles.push(rid);
          }
          if (savedRoles.length > 0) await member.roles.remove(savedRoles, reason).catch(() => null);
        }
        await member.roles.add(config.moderation.mutedRoleId, reason).catch(() => null);
      } else {
        await member.timeout(durationMs ?? 3_600_000, reason).catch(() => null);
      }
      await dmUserNotice(ctx, member.id, tr(ctx.config, 'Mute'), reason, durationMs, silent);
      const created = await createModCase({
        guildId: guild.id,
        action: 'mute',
        targetId: member.id,
        moderatorId: ctx.authorId,
        reason,
        durationMs,
        points: config.autoPunish.pointValues.mute,
        savedRoles,
      });
      if (durationMs && !config.moderation.useTimeoutsForMute) {
        await ScheduledTaskModel.create({
          kind: 'temp_mute_expire',
          guildId: guild.id,
          targetId: member.id,
          caseNumber: created.caseNumber,
          executeAt: new Date(Date.now() + durationMs),
        });
      }
      await sendModLogEntry(ctx, created.caseNumber, 'mute', member.id, reason, durationMs);
      await runAutoPunishHook(ctx, member.id);
      await ctx.reply({
        content: tr(ctx.config, 'Muted <@{member}>{duration} (Case #{caseNumber}).', {
          member: member.id,
          duration: forTime(ctx, durationMs),
          caseNumber: created.caseNumber,
        }),
        silent: silent || config.moderation.silentOnSuccess,
      });
      return true;
    }

    case 'unmute': {
      const explicitFirst = parseSnowflake(tokens[0]) ? tokens[0] : null;
      const targetRes = resolveTargetFromMessageOrArg({
        explicitUserArg: explicitFirst,
        repliedAuthorId: ctx.repliedMessageAuthorId,
        replyToModerateEnabled: config.moderation.replyToModerate,
        restArgs: explicitFirst ? tokens.slice(1).join(' ') : cleanInput,
      });
      if (!targetRes.targetUserId) {
        await ctx.reply(tr(ctx.config, 'Specify a user to unmute.'));
        return true;
      }
      const member = await guild.members.fetch(targetRes.targetUserId).catch(() => null);
      if (await isQuarantined(guild.id, targetRes.targetUserId)) {
        await ctx.reply(tr(ctx.config, QUARANTINED_HINT));
        return true;
      }
      const reason = resolvePresetReason(
        targetRes.remainingArgs || tr(ctx.config, 'Unmuted'),
        config.moderation.presetReasons,
        tr(ctx.config, 'No reason provided')
      );
      if (member) {
        if (member.isCommunicationDisabled()) await member.timeout(null, reason).catch(() => null);
        if (config.moderation.mutedRoleId && member.roles.cache.has(config.moderation.mutedRoleId)) {
          await member.roles.remove(config.moderation.mutedRoleId, reason).catch(() => null);
        }
        const lastMute = await ModCaseModel.findOne({
          guildId: guild.id,
          targetId: member.id,
          action: 'mute',
          active: true,
        }).sort({ caseNumber: -1 });
        if (lastMute?.savedRoles?.length) {
          await member.roles.add(lastMute.savedRoles.filter((r: string) => guild.roles.cache.has(r))).catch(() => null);
          lastMute.active = false;
          await lastMute.save();
        }
      }
      const created = await createModCase({
        guildId: guild.id,
        action: 'unmute',
        targetId: targetRes.targetUserId,
        moderatorId: ctx.authorId,
        reason,
      });
      await sendModLogEntry(ctx, created.caseNumber, 'unmute', targetRes.targetUserId, reason, null);
      await ctx.reply({
        content: tr(ctx.config, 'Unmuted <@{targetUserId}> (Case #{caseNumber}).', {
          targetUserId: targetRes.targetUserId,
          caseNumber: created.caseNumber,
        }),
        silent: silent || config.moderation.silentOnSuccess,
      });
      return true;
    }

    case 'kick': {
      const member = await resolveGuildMember(guild, tokens[0]);
      if (!member) {
        await ctx.reply(tr(ctx.config, 'Specify a valid member to kick.'));
        return true;
      }
      {
        const blocked = checkModerationTarget(ctx.member, member, member.id);
        if (blocked) {
          await ctx.reply({ content: trText(ctx.config, blocked), ephemeral: true });
          return true;
        }
      }
      if (!member.kickable) {
        await ctx.reply(tr(ctx.config, 'NightBot cannot kick this member due to role hierarchy.'));
        return true;
      }
      if (config.moderation.requireReasons && tokens.length < 2) {
        await ctx.reply(tr(ctx.config, 'A reason is required.'));
        return true;
      }
      const reason = resolvePresetReason(
        tokens.slice(1).join(' '),
        config.moderation.presetReasons,
        tr(ctx.config, 'No reason provided')
      );
      await dmUserNotice(ctx, member.id, tr(ctx.config, 'Kick'), reason, null, silent);
      await member.kick(reason);
      void countDestructiveAction(guild, ctx.authorId, 'kick');
      const created = await createModCase({
        guildId: guild.id,
        action: 'kick',
        targetId: member.id,
        moderatorId: ctx.authorId,
        reason,
        points: config.autoPunish.pointValues.kick,
      });
      await sendModLogEntry(ctx, created.caseNumber, 'kick', member.id, reason, null);
      await ctx.reply({
        content: tr(ctx.config, 'Kicked **{username}** (Case #{caseNumber}).', {
          username: member.user.username,
          caseNumber: created.caseNumber,
        }),
        silent: silent || config.moderation.silentOnSuccess,
      });
      return true;
    }

    case 'ban':
    case 'softban': {
      const targetId = parseSnowflake(tokens[0]);
      if (!targetId) {
        await ctx.reply(tr(ctx.config, 'Specify a valid user mention or user ID.'));
        return true;
      }
      {
        const targetMember = await guild.members.fetch(targetId).catch(() => null);
        const blocked = checkModerationTarget(ctx.member, targetMember, targetId);
        if (blocked) {
          await ctx.reply({ content: trText(ctx.config, blocked), ephemeral: true });
          return true;
        }
        if (targetMember && !targetMember.bannable) {
          await ctx.reply(tr(ctx.config, 'NightBot cannot ban this member due to role hierarchy.'));
          return true;
        }
      }
      const rest = tokens.slice(1).join(' ');
      const parsed =
        commandName === 'ban'
          ? parseLeadingDurationAndReason(ctx, rest, COMMAND_DURATION_BOUNDS.ban, ctx.explicitDuration)
          : { durationMs: null, reasonText: rest };
      if (parsed.error) {
        await ctx.reply(parsed.error);
        return true;
      }
      const durationMs =
        parsed.durationMs ?? (commandName === 'ban' ? (config.moderation.defaultBanDurationMs ?? null) : null);
      if (config.moderation.requireReasons && !parsed.reasonText) {
        await ctx.reply(tr(ctx.config, 'A reason is required.'));
        return true;
      }
      const reason = resolvePresetReason(
        parsed.reasonText,
        config.moderation.presetReasons,
        tr(ctx.config, 'No reason provided')
      );
      await dmUserNotice(
        ctx,
        targetId,
        commandName === 'softban' ? tr(ctx.config, 'Softban') : tr(ctx.config, 'Ban'),
        reason,
        durationMs,
        silent
      );
      await guild.members.ban(targetId, {
        deleteMessageSeconds: Math.min(604800, Math.max(0, config.moderation.banDeleteDays) * 86400),
        reason,
      });
      void countDestructiveAction(guild, ctx.authorId, 'ban');
      if (commandName === 'softban') {
        await guild.members.unban(targetId, tr(ctx.config, 'Softban')).catch(() => null);
      }
      const created = await createModCase({
        guildId: guild.id,
        action: commandName,
        targetId,
        moderatorId: ctx.authorId,
        reason,
        durationMs,
        points: config.autoPunish.pointValues[commandName],
      });
      if (durationMs && commandName === 'ban') {
        await ScheduledTaskModel.create({
          kind: 'temp_ban_expire',
          guildId: guild.id,
          targetId,
          caseNumber: created.caseNumber,
          executeAt: new Date(Date.now() + durationMs),
        });
      }
      await sendModLogEntry(ctx, created.caseNumber, commandName, targetId, reason, durationMs);
      await ctx.reply({
        content:
          commandName === 'softban'
            ? tr(ctx.config, 'Softbanned <@{targetId}> (Case #{caseNumber}).', {
                targetId,
                caseNumber: created.caseNumber,
              })
            : tr(ctx.config, 'Banned <@{targetId}>{duration} (Case #{caseNumber}).', {
                targetId,
                duration: forTime(ctx, durationMs),
                caseNumber: created.caseNumber,
              }),
        silent: silent || config.moderation.silentOnSuccess,
      });
      return true;
    }

    case 'unban': {
      const targetId = parseSnowflake(tokens[0]);
      if (!targetId) {
        await ctx.reply(tr(ctx.config, 'Provide a valid user ID to unban.'));
        return true;
      }
      const reason = resolvePresetReason(
        tokens.slice(1).join(' ') || tr(ctx.config, 'Unbanned'),
        config.moderation.presetReasons,
        tr(ctx.config, 'No reason provided')
      );
      await guild.members.unban(targetId, reason);
      const created = await createModCase({
        guildId: guild.id,
        action: 'unban',
        targetId,
        moderatorId: ctx.authorId,
        reason,
      });
      await sendModLogEntry(ctx, created.caseNumber, 'unban', targetId, reason, null);
      await ctx.reply({
        content: tr(ctx.config, 'Unbanned <@{targetId}> (Case #{caseNumber}).', {
          targetId,
          caseNumber: created.caseNumber,
        }),
        silent: silent || config.moderation.silentOnSuccess,
      });
      return true;
    }

    case 'lock':
    case 'unlock': {
      const firstId = parseSnowflake(tokens[0]);
      const targetChannelId = firstId && guild.channels.cache.has(firstId) ? firstId : ctx.channelId;
      const ch = await guild.channels.fetch(targetChannelId).catch(() => null);
      if (!ch || !('permissionOverwrites' in ch) || ch.isDMBased()) {
        await ctx.reply(tr(ctx.config, 'Target channel cannot be locked/unlocked.'));
        return true;
      }
      const restStart = firstId && guild.channels.cache.has(firstId) ? 1 : 0;
      const rest = tokens.slice(restStart).join(' ');
      const parsed =
        commandName === 'lock'
          ? parseLeadingDurationAndReason(ctx, rest, COMMAND_DURATION_BOUNDS.lock, ctx.explicitDuration)
          : { durationMs: null, reasonText: rest };
      if (parsed.error) {
        await ctx.reply(parsed.error);
        return true;
      }
      const roleId = guild.id;
      await (ch as TextChannel).permissionOverwrites.edit(roleId, {
        SendMessages: commandName === 'lock' ? false : null,
      });
      if (commandName === 'lock' && parsed.durationMs) {
        await ScheduledTaskModel.create({
          kind: 'temp_lock_expire',
          guildId: guild.id,
          targetId: ch.id,
          channelId: ch.id,
          payload: { roleId },
          executeAt: new Date(Date.now() + parsed.durationMs),
        });
      }
      await ctx.reply(
        commandName === 'unlock'
          ? tr(ctx.config, 'Unlocked <#{ch}>.', { ch: ch.id })
          : tr(ctx.config, 'Locked <#{ch}>{duration}.', { ch: ch.id, duration: forTime(ctx, parsed.durationMs) })
      );
      return true;
    }

    case 'locked': {
      const locks = await ScheduledTaskModel.find({
        guildId: guild.id,
        kind: 'temp_lock_expire',
        status: 'pending',
      }).lean();
      if (locks.length === 0) {
        await ctx.reply(tr(ctx.config, 'No channels currently have active timed locks.'));
      } else {
        await ctx.reply({
          embed: buildNightEmbed(
            tr(ctx.config, 'Locked Channels'),
            locks
              .map((l) =>
                tr(ctx.config, '<#{channel}> — unlocks <t:{time}:R>', {
                  channel: l.channelId,
                  time: Math.floor(new Date(l.executeAt).getTime() / 1000),
                })
              )
              .join('\n')
          ),
        });
      }
      return true;
    }

    case 'slowmode': {
      const chId = parseSnowflake(tokens[0]);
      const targetChannelId = chId && guild.channels.cache.has(chId) ? chId : ctx.channelId;
      const ch = await guild.channels.fetch(targetChannelId).catch(() => null);
      if (!ch || !('setRateLimitPerUser' in ch)) {
        await ctx.reply(tr(ctx.config, 'Cannot configure slowmode on this channel.'));
        return true;
      }
      const valArg = ctx.explicitDuration ?? (chId && guild.channels.cache.has(chId) ? tokens[1] : tokens[0]);
      if (!valArg) {
        await ctx.reply(
          tr(ctx.config, 'Current slowmode in <#{ch}> is **{time}**.', {
            ch: ch.id,
            time: trDuration(ctx.config, (ch as TextChannel).rateLimitPerUser * 1000),
          })
        );
        return true;
      }
      const sec =
        valArg.toLowerCase() === 'off' || valArg === '0'
          ? 0
          : (() => {
              const p = parseDuration(valArg, COMMAND_DURATION_BOUNDS.slowmode);
              return p && !p.error ? Math.round(p.durationMs / 1000) : -1;
            })();
      if (sec < 0) {
        await ctx.reply(tr(ctx.config, 'Slowmode must be `off` or between `0s` and `6h`.'));
        return true;
      }
      await (ch as TextChannel).setRateLimitPerUser(sec, tr(ctx.config, 'Changed by {user}', { user: ctx.authorTag }));
      await ctx.reply(
        tr(ctx.config, 'Set slowmode in <#{ch}> to **{value}**.', {
          ch: ch.id,
          value: sec === 0 ? tr(ctx.config, 'off') : trDuration(ctx.config, sec * 1000),
        })
      );
      return true;
    }

    case 'purge': {
      const ch = await guild.channels.fetch(ctx.channelId).catch(() => null);
      if (!ch || !ch.isTextBased() || ch.isDMBased() || !('bulkDelete' in ch)) {
        await ctx.reply(tr(ctx.config, 'This channel does not support bulk purge.'));
        return true;
      }
      const sub = tokens[0]?.toLowerCase();
      const filterSubs = [
        'bots',
        'notbots',
        'embeds',
        'gifs',
        'uploads',
        'voice-notes',
        'polls',
        'stickers',
        'system',
        'reactions',
        'contains',
        'excludes',
        'startswith',
        'endswith',
      ];
      const hasSub = Boolean(sub && filterSubs.includes(sub));
      const argAfterSub = hasSub ? tokens[1] : tokens[0];
      const countMatch = /^\d+$/.test(argAfterSub ?? '') ? Math.min(100, Math.max(1, Number(argAfterSub))) : null;
      const timeArg = ctx.explicitDuration ?? (countMatch ? null : argAfterSub);
      const timeParsed = timeArg ? parseDuration(timeArg, COMMAND_DURATION_BOUNDS.purge) : null;
      if (!countMatch && (!timeParsed || timeParsed.error)) {
        await ctx.reply(
          tr(ctx.config, 'Usage: `purge [filter] <count|time> [text]` (1-100 messages, or a time up to 14 days).')
        );
        return true;
      }
      const ownReplyId = await pendingReplyId(ctx);
      // One extra, because the command message (or NightBot's pending reply) is among the latest messages.
      const fetched = await (ch as TextChannel).messages.fetch({ limit: Math.min(100, (countMatch ?? 100) + 1) });
      const cutoff =
        timeParsed && !timeParsed.error ? Date.now() - timeParsed.durationMs : Date.now() - 14 * 86_400_000;
      const phrase = tokens
        .slice(hasSub ? 2 : 1)
        .join(' ')
        .toLowerCase();

      const candidates = [...fetched.values()].filter((m: Message) => {
        if (m.id === ctx.sourceMessage?.id || m.id === ownReplyId) return false;
        if (!config.moderation.allowPurgePinned && m.pinned) return false;
        if (m.createdTimestamp < cutoff || Date.now() - m.createdTimestamp >= 14 * 86_400_000) return false;
        if (!hasSub) return true;
        if (sub === 'bots') return m.author.bot;
        if (sub === 'notbots') return !m.author.bot;
        if (sub === 'embeds') return m.embeds.length > 0;
        if (sub === 'gifs') return m.content.includes('.gif') || m.embeds.some((e) => e.data.type === 'gifv');
        if (sub === 'uploads') return m.attachments.size > 0;
        if (sub === 'voice-notes') return m.attachments.some((a) => (a.contentType ?? '').startsWith('audio/'));
        if (sub === 'polls') return Boolean(m.poll);
        if (sub === 'stickers') return m.stickers.size > 0;
        if (sub === 'system') return m.system;
        if (sub === 'reactions') return m.reactions.cache.size > 0;
        if (sub === 'contains') return m.content.toLowerCase().includes(phrase);
        if (sub === 'excludes') return !m.content.toLowerCase().includes(phrase);
        if (sub === 'startswith') return m.content.toLowerCase().startsWith(phrase);
        if (sub === 'endswith') return m.content.toLowerCase().endsWith(phrase);
        return true;
      });
      const toDelete = countMatch ? candidates.slice(0, countMatch) : candidates;
      const deleted = toDelete.length > 0 ? await (ch as TextChannel).bulkDelete(toDelete, true) : null;
      const delCount = deleted?.size ?? 0;
      await ctx.reply(
        delCount === 1
          ? tr(ctx.config, 'Deleted **1** message.')
          : tr(ctx.config, 'Deleted **{count}** messages.', { count: delCount })
      );
      return true;
    }

    case 'clean': {
      const ch = await guild.channels.fetch(ctx.channelId).catch(() => null);
      if (!ch || !ch.isTextBased() || ch.isDMBased() || !('bulkDelete' in ch)) return true;
      const limit = Math.min(100, Math.max(1, Number(tokens[0]) || 25));
      const fetched = await (ch as TextChannel).messages.fetch({ limit: 100 });
      const botId = guild.client.user?.id;
      const ownReplyId = await pendingReplyId(ctx);
      const botMsgs = [...fetched.values()]
        .filter(
          (m) => m.author.id === botId && m.id !== ownReplyId && Date.now() - m.createdTimestamp < 14 * 86_400_000
        )
        .slice(0, limit);
      const res = botMsgs.length > 0 ? await (ch as TextChannel).bulkDelete(botMsgs, true) : null;
      await ctx.reply(tr(ctx.config, 'Deleted **{count}** of NightBot’s messages.', { count: res?.size ?? 0 }));
      return true;
    }

    case 'case': {
      const arg = tokens[0]?.toLowerCase();
      const doc =
        arg === 'last' || !arg
          ? await ModCaseModel.findOne({ guildId: guild.id }).sort({ caseNumber: -1 }).lean()
          : await ModCaseModel.findOne({ guildId: guild.id, caseNumber: Number(arg) }).lean();
      if (!doc) {
        await ctx.reply(tr(ctx.config, 'Case not found.'));
        return true;
      }
      await ctx.reply({
        embed: buildNightEmbed(
          tr(ctx.config, 'Case #{caseNumber} ({action})', {
            caseNumber: doc.caseNumber,
            action: trAction(ctx.config, doc.action),
          }),
          tr(
            ctx.config,
            '**Target:** <@{targetId}> (`{targetId}`)\n**Moderator:** <@{moderatorId}>\n**Reason:** {reason}\n**Voided:** {value}',
            {
              targetId: doc.targetId,
              moderatorId: doc.moderatorId,
              reason: doc.reason,
              value: yesNo(ctx.config, doc.voided),
            }
          )
        ),
      });
      return true;
    }

    case 'editcase': {
      const numArg = tokens[0]?.toLowerCase();
      const targetDoc =
        numArg === 'last'
          ? await ModCaseModel.findOne({ guildId: guild.id }).sort({ caseNumber: -1 }).lean()
          : await ModCaseModel.findOne({ guildId: guild.id, caseNumber: Number(numArg) }).lean();
      if (!targetDoc) {
        await ctx.reply(tr(ctx.config, 'Case not found.'));
        return true;
      }
      const newReason = tokens.slice(1).join(' ');
      if (!newReason) {
        await ctx.reply(tr(ctx.config, 'Provide a new reason for the case.'));
        return true;
      }
      await editModCaseReason(guild.id, targetDoc.caseNumber, newReason);
      await ctx.reply(
        tr(ctx.config, 'Updated Case **#{caseNumber}** reason to: {newReason}', {
          caseNumber: targetDoc.caseNumber,
          newReason,
        })
      );
      return true;
    }

    case 'void': {
      const num = Number(tokens[0]);
      if (Number.isInteger(num) && num > 0) {
        const updated = await voidModCase(guild.id, num, ctx.authorId);
        await ctx.reply(
          updated
            ? tr(ctx.config, 'Voided Case **#{num}**.', { num })
            : tr(ctx.config, 'Case #{num} not found or already voided.', { num })
        );
        return true;
      }
      const userId = parseSnowflake(tokens[0]);
      if (!userId) {
        await ctx.reply(tr(ctx.config, 'Specify a case number or user to void cases for.'));
        return true;
      }
      const filterAct = tokens[1]?.toLowerCase();
      const validActions = [
        'warn',
        'mute',
        'unmute',
        'kick',
        'softban',
        'ban',
        'unban',
        'lock',
        'unlock',
        'quarantine',
        'unquarantine',
      ];
      const count = await voidAllUserCases(
        guild.id,
        userId,
        ctx.authorId,
        filterAct && validActions.includes(filterAct) ? (filterAct as never) : undefined
      );
      await ctx.reply(tr(ctx.config, 'Voided **{count}** cases for <@{userId}>.', { count, userId }));
      return true;
    }

    case 'modlogs': {
      const userId = parseSnowflake(tokens[0]) ?? ctx.authorId;
      await ctx.reply(
        await buildModlogsPage(guild.id, userId, config.moderation.defaultModlogsPage ?? 'modlogs', config)
      );
      return true;
    }

    case 'modstats': {
      const targetId = parseSnowflake(tokens[0]) ?? undefined;
      const stats = await getGuildModStats(guild.id, targetId);
      const lines = Object.entries(stats.byModerator)
        .sort((a, b) => b[1].total - a[1].total)
        .slice(0, 10)
        .map(([id, s], idx) =>
          tr(ctx.config, '{idx}. <@{id}> — **{total}** ({manual} manual / {automatic} auto)', {
            idx: idx + 1,
            id,
            total: s.total,
            manual: s.manual,
            automatic: s.automatic,
          })
        );
      await ctx.reply({
        embed: buildNightEmbed(
          tr(ctx.config, 'Moderation Statistics'),
          tr(
            ctx.config,
            'Active Cases: **{totalActiveCases}**\nWarns: {warn} | Mutes: {mute} | Kicks: {kick} | Bans: {ban}\n\n{value}',
            {
              totalActiveCases: stats.totalActiveCases,
              warn: stats.byAction.warn,
              mute: stats.byAction.mute,
              kick: stats.byAction.kick,
              ban: stats.byAction.ban,
              value: lines.join('\n') || tr(ctx.config, 'No cases yet.'),
            }
          )
        ),
      });
      return true;
    }

    case 'moderations': {
      const active = await ModCaseModel.find({ guildId: guild.id, active: true, voided: false })
        .sort({ caseNumber: -1 })
        .limit(15)
        .lean();
      if (active.length === 0) {
        await ctx.reply(tr(ctx.config, 'No active moderation cases.'));
        return true;
      }
      await ctx.reply({
        embed: buildNightEmbed(
          tr(ctx.config, 'Active Moderations ({count})', { count: active.length }),
          active
            .map((c) => `**#${c.caseNumber}** ${trAction(ctx.config, c.action)} — <@${c.targetId}> (${c.reason})`)
            .join('\n')
        ),
      });
      return true;
    }

    case 'note': {
      const sub = tokens[0]?.toLowerCase();
      if (sub === 'edit') {
        const userId = parseSnowflake(tokens[1]);
        const noteRef = tokens[2];
        const newText = tokens.slice(3).join(' ');
        if (!userId || !noteRef || !newText) {
          await ctx.reply(tr(ctx.config, 'Usage: {usage}', { usage: '`note edit <user> <noteId|last> <text>`' }));
          return true;
        }
        const doc =
          noteRef === 'last'
            ? await MemberNoteModel.findOne({ guildId: guild.id, targetId: userId }).sort({ createdAt: -1 })
            : await MemberNoteModel.findOne({ guildId: guild.id, targetId: userId, noteId: noteRef });
        if (!doc) {
          await ctx.reply(tr(ctx.config, 'Note not found.'));
          return true;
        }
        doc.history.push({ content: doc.content, editedBy: ctx.authorId, editedAt: new Date() });
        doc.content = newText;
        await doc.save();
        await ctx.reply(tr(ctx.config, 'Updated note `{noteId}` for <@{userId}>.', { noteId: doc.noteId, userId }));
        return true;
      }
      if (sub === 'remove' || sub === 'delete') {
        const userId = parseSnowflake(tokens[1]);
        const noteRef = tokens[2];
        if (!userId || !noteRef) {
          await ctx.reply(tr(ctx.config, 'Usage: {usage}', { usage: '`note remove <user> <noteId|last|all>`' }));
          return true;
        }
        if (noteRef === 'all') {
          const res = await MemberNoteModel.deleteMany({ guildId: guild.id, targetId: userId });
          await ctx.reply(
            tr(ctx.config, 'Removed **{deletedCount}** notes from <@{userId}>.', {
              deletedCount: res.deletedCount,
              userId,
            })
          );
        } else {
          const target =
            noteRef === 'last'
              ? await MemberNoteModel.findOneAndDelete(
                  { guildId: guild.id, targetId: userId },
                  { sort: { createdAt: -1 } }
                )
              : await MemberNoteModel.findOneAndDelete({ guildId: guild.id, targetId: userId, noteId: noteRef });
          await ctx.reply(
            target
              ? tr(ctx.config, 'Removed note `{noteId}`.', { noteId: target.noteId })
              : tr(ctx.config, 'Note not found.')
          );
        }
        return true;
      }
      const userId = parseSnowflake(tokens[0]);
      const content = tokens.slice(1).join(' ');
      if (!userId || !content) {
        await ctx.reply(tr(ctx.config, 'Usage: {usage}', { usage: '`note <user> <text>`' }));
        return true;
      }
      const noteId = crypto.randomBytes(3).toString('hex');
      await MemberNoteModel.create({ guildId: guild.id, targetId: userId, noteId, authorId: ctx.authorId, content });
      await ctx.reply(tr(ctx.config, 'Added note `{noteId}` to <@{userId}>.', { noteId, userId }));
      return true;
    }

    case 'notes': {
      const sub = tokens[0]?.toLowerCase() === 'view';
      const userId = parseSnowflake(sub ? tokens[1] : tokens[0]);
      if (!userId) {
        await ctx.reply(tr(ctx.config, 'Specify a user to view notes for.'));
        return true;
      }
      const notes = await MemberNoteModel.find({ guildId: guild.id, targetId: userId }).sort({ createdAt: -1 }).lean();
      if (notes.length === 0) {
        await ctx.reply(tr(ctx.config, 'No moderator notes on <@{userId}>.', { userId }));
        return true;
      }
      await ctx.reply({
        embed: buildNightEmbed(
          tr(ctx.config, 'Notes for {userId} ({count})', { userId, count: notes.length }),
          notes
            .map((n) =>
              tr(ctx.config, '`{noteId}` by <@{author}>: {content}', {
                noteId: n.noteId,
                author: n.authorId,
                content: n.content,
              })
            )
            .join('\n')
        ),
      });
      return true;
    }

    case 'points': {
      const userId = parseSnowflake(tokens[0]) ?? ctx.authorId;
      const cases = await ModCaseModel.find({ guildId: guild.id, targetId: userId, voided: false }).lean();
      let pts = 0;
      for (const c of cases) {
        pts += (config.autoPunish.pointValues as Record<string, number>)[c.action] ?? 0;
      }
      await ctx.reply(
        tr(ctx.config, '<@{userId}> currently holds **{pts}** Auto Punish points across **{count}** active cases.', {
          userId,
          pts,
          count: cases.length,
        })
      );
      return true;
    }

    case 'presets': {
      const q = (tokens[0]?.toLowerCase() === 'view' ? tokens.slice(1) : tokens).join(' ').toLowerCase();
      const matched = config.moderation.presetReasons.filter(
        (p) => !q || p.shortcut.toLowerCase().includes(q) || p.reason.toLowerCase().includes(q)
      );
      const text =
        matched.length > 0
          ? matched.map((p) => `\`${p.shortcut}\` -> ${p.reason}`).join('\n')
          : tr(ctx.config, 'No preset reasons configured.');
      await ctx.reply({ embed: buildNightEmbed(tr(ctx.config, 'Moderation Presets'), text) });
      return true;
    }

    case 'inviteinfo': {
      const rawInv = tokens[0];
      if (!rawInv) {
        await ctx.reply(tr(ctx.config, 'Provide a Discord invite code or URL.'));
        return true;
      }
      const code = rawInv.split('/').pop() ?? rawInv;
      const invite = await guild.client.fetchInvite(code).catch(() => null);
      if (!invite) {
        await ctx.reply(tr(ctx.config, 'Invite not found or invalid.'));
        return true;
      }
      await ctx.reply({
        embed: buildNightEmbed(
          tr(ctx.config, 'Invite: {code}', { code: invite.code }),
          tr(
            ctx.config,
            '**Server:** {name} (`{id}`)\n**Members:** {memberCount} ({presenceCount} online)\n**Inviter:** {username}',
            {
              name: invite.guild?.name ?? tr(ctx.config, 'Unknown'),
              id: invite.guild?.id ?? 'N/A',
              memberCount: invite.memberCount ?? 'N/A',
              presenceCount: invite.presenceCount ?? 0,
              username: invite.inviter?.username ?? tr(ctx.config, 'Unknown'),
            }
          )
        ),
      });
      return true;
    }

    case 'transfermodlogs': {
      if (!isMemberAdmin(ctx.member)) {
        await ctx.reply(tr(ctx.config, 'Administrator or Manage Server permission is required to transfer modlogs.'));
        return true;
      }
      const fromId = parseSnowflake(tokens[0]);
      const toId = parseSnowflake(tokens[1]);
      if (!fromId || !toId) {
        await ctx.reply(tr(ctx.config, 'Usage: {usage}', { usage: '`transfermodlogs <fromUserId> <toUserId>`' }));
        return true;
      }
      const count = await transferModCases(guild.id, fromId, toId);
      await ctx.reply(
        tr(ctx.config, 'Transferred **{count}** moderation cases from <@{fromId}> to <@{toId}>.', {
          count,
          fromId,
          toId,
        })
      );
      return true;
    }

    default:
      return false;
  }
}
