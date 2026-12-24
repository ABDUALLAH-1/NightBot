import { Events, MessageFlags, type Client, type Message } from 'discord.js';
import { AutomodInfractionModel } from '../db/models/Moderation.js';
import { MessageCacheModel, ScheduledTaskModel } from '../db/models/System.js';
import { createModCase } from '../services/caseService.js';
import { getGuildConfig, invalidateGuildConfig } from '../services/guildConfigCache.js';
import { cancelGuildDataDeletion, markGuildsServed, scheduleGuildDataDeletion } from '../services/guildDataService.js';
import {
  executeBuiltInCommand,
  handleChatInputCommand,
  handleSlashAutocomplete,
  handlePrefixMessage,
} from './commands/dispatcher.js';
import { isMemberAdmin, isMemberMod, type CommandReplyPayload } from './commands/helpers.js';
import { evaluateAutomodMessage, safeApplyTimeout, type AutomodRuntimeState } from './plugins/automodEngine.js';
import { handleAutoReply } from './plugins/autoReply.js';
import { autoSlowmodeController } from './plugins/autoSlowmode.js';
import { cacheMessageSnapshot, emitGuildLog, handleLoggedMessageDelete } from './plugins/logging.js';
import { handleReactionRoleButton, handleReactionRoleReaction } from './plugins/reactionRoles.js';
import { handleReportInteraction } from './plugins/reports.js';
import { handleStarboardReaction } from './plugins/starboard.js';
import { handleSuggestionInteraction } from './plugins/suggestions.js';
import { handleMemberWelcomeJoin, handleMemberWelcomeLeave } from './plugins/welcome.js';

const automodState: AutomodRuntimeState = {
  userMessageTimestamps: new Map(),
  recentChannelMessages: new Map(),
};

const AUTOMOD_STATE_MAX_AGE_MS = 10 * 60_000;

/** Drops automod spam-tracking entries older than 10 minutes so the maps cannot grow forever. */
export function pruneAutomodState(state: AutomodRuntimeState, now = Date.now()): void {
  for (const [key, stamps] of state.userMessageTimestamps) {
    const fresh = stamps.filter((t) => now - t < AUTOMOD_STATE_MAX_AGE_MS);
    if (fresh.length === 0) state.userMessageTimestamps.delete(key);
    else if (fresh.length !== stamps.length) state.userMessageTimestamps.set(key, fresh);
  }
  for (const [key, msgs] of state.recentChannelMessages) {
    const fresh = msgs.filter((m) => now - m.ts < AUTOMOD_STATE_MAX_AGE_MS);
    if (fresh.length === 0) state.recentChannelMessages.delete(key);
    else if (fresh.length !== msgs.length) state.recentChannelMessages.set(key, fresh);
  }
}

/**
 * Wraps an async event listener so a rejected promise is logged instead of becoming an
 * unhandled rejection (which would stop the Node process).
 */
export function safeListener<A extends unknown[]>(
  name: string,
  fn: (...args: A) => Promise<unknown>
): (...args: A) => void {
  return (...args: A) => {
    fn(...args).catch((err) => console.error(`[NightBot] ${name} handler error:`, err));
  };
}

async function applyRepeatOffenderAction(message: Message, cfg: Awaited<ReturnType<typeof getGuildConfig>>) {
  if (!message.guild || !message.member) return;
  const ro = cfg.automod.repeatOffender;
  const botId = message.client.user?.id ?? message.author.id;
  const reason = 'NightBot Automod Repeat Offender';
  const member = message.member;
  const durationMs = ro.durationMs ?? 300_000;

  if (ro.action === 'temp_mute' || ro.action === 'perm_mute') {
    if (!member.moderatable) return;
    // Discord timeouts max out at 28 days; "perm" mute uses the maximum.
    const ms = ro.action === 'perm_mute' ? 28 * 86_400_000 : durationMs;
    await safeApplyTimeout(member as never, ms, reason);
    await createModCase({
      guildId: message.guild.id,
      action: 'mute',
      targetId: member.id,
      moderatorId: botId,
      reason,
      durationMs: ms,
      automatic: true,
    });
  } else if (ro.action === 'kick') {
    if (!member.kickable) return;
    await member.kick(reason).catch(() => null);
    await createModCase({
      guildId: message.guild.id,
      action: 'kick',
      targetId: member.id,
      moderatorId: botId,
      reason,
      automatic: true,
    });
  } else if (ro.action === 'temp_ban' || ro.action === 'perm_ban') {
    if (!member.bannable) return;
    await message.guild.members.ban(member.id, { reason }).catch(() => null);
    const banDuration = ro.action === 'temp_ban' ? durationMs : null;
    const created = await createModCase({
      guildId: message.guild.id,
      action: 'ban',
      targetId: member.id,
      moderatorId: botId,
      reason,
      durationMs: banDuration,
      automatic: true,
    });
    if (banDuration) {
      await ScheduledTaskModel.create({
        kind: 'temp_ban_expire',
        guildId: message.guild.id,
        targetId: member.id,
        caseNumber: created.caseNumber,
        executeAt: new Date(Date.now() + banDuration),
      });
    }
  }

  // Reset the counter so the next single violation doesn't punish again immediately.
  await AutomodInfractionModel.deleteMany({ guildId: message.guild.id, userId: member.id }).catch(() => null);
}

async function runAutomodOnMessage(message: Message): Promise<boolean> {
  if (!message.guild || message.author.bot || !message.member) return false;
  const cfg = await getGuildConfig(message.guild.id);
  if (!cfg.enabledPlugins?.automod) return false;

  const parentId = 'parentId' in message.channel ? message.channel.parentId : null;
  const memberRoles = [...message.member.roles.cache.keys()];
  const attachments = [...message.attachments.values()];
  const imageAttachmentCount = attachments.filter((a) => (a.contentType ?? '').startsWith('image/')).length;
  const pollTexts = message.poll
    ? [message.poll.question.text ?? '', ...message.poll.answers.map((a) => a.text ?? '')]
    : [];

  const hit = evaluateAutomodMessage(
    {
      guildId: message.guild.id,
      channelId: message.channel.id,
      parentId,
      authorId: message.author.id,
      memberRoleIds: memberRoles,
      isBot: message.author.bot,
      isModeratorOrAdmin: isMemberMod(message.member, cfg),
      content: message.content,
      attachmentCount: attachments.length,
      imageAttachmentCount,
      attachmentFilenames: attachments.map((a) => a.name ?? ''),
      stickerCount: message.stickers.size,
      mentionCount: message.mentions.users.size + message.mentions.roles.size,
      mentionedUserIds: [...message.mentions.users.keys()],
      mentionedRoleIds: [...message.mentions.roles.keys()],
      pollTexts,
      timestampMs: Date.now(),
    },
    { ...cfg.automod, enabled: true },
    automodState
  );

  if (!hit) return false;

  if ((hit.action === 'delete' || hit.action === 'delete_warn') && message.deletable) {
    await message.delete().catch(() => null);
  }

  if (hit.action === 'warn' || hit.action === 'delete_warn') {
    await AutomodInfractionModel.create({
      guildId: message.guild.id,
      userId: message.author.id,
      filterKey: hit.filterKey,
    }).catch(() => null);

    await createModCase({
      guildId: message.guild.id,
      action: 'warn',
      targetId: message.author.id,
      moderatorId: message.client.user?.id ?? message.author.id,
      reason: `[Automod: ${hit.filterKey}] ${hit.reason}`,
      automatic: true,
    });

    if (cfg.automod.dmOnWarn) {
      await message.author.send(`Automod notice in **${message.guild.name}**: ${hit.reason}`).catch(() => null);
    }

    if (cfg.automod.repeatOffender.enabled) {
      const recentCount = await AutomodInfractionModel.countDocuments({
        guildId: message.guild.id,
        userId: message.author.id,
      });
      if (recentCount >= cfg.automod.repeatOffender.maxViolations) {
        await applyRepeatOffenderAction(message, cfg);
      }
    }
  }

  await emitGuildLog({
    guild: message.guild,
    cfg,
    eventKey: 'discordAutomodActionExecution',
    sourceChannelId: message.channel.id,
    title: `Automod Triggered (${hit.filterKey})`,
    description: `**User:** <@${message.author.id}>\n**Channel:** <#${message.channel.id}>\n**Action:** ${hit.action}\n**Reason:** ${hit.reason}`,
  });

  return hit.action === 'delete' || hit.action === 'delete_warn';
}

export function wireBotEvents(client: Client): void {
  client.on(
    Events.MessageCreate,
    safeListener('MessageCreate', async (message) => {
      try {
        if (!message.guild || message.author.bot) return;
        const cfg = await getGuildConfig(message.guild.id);
        await cacheMessageSnapshot(message, cfg);

        if (cfg.enabledPlugins?.['auto-slowmode']) {
          const chRule = cfg.autoSlowmode.channels.find(
            (c: { channelId: string; enabled: boolean }) => c.channelId === message.channel.id && c.enabled
          );
          if (chRule && 'setRateLimitPerUser' in message.channel) {
            const exempt = Boolean(message.member && isMemberMod(message.member, cfg));
            autoSlowmodeController.recordMessage(message.guild.id, message.channel.id, exempt, Date.now());
            const nextSec = autoSlowmodeController.evaluateChannel(
              message.guild.id,
              chRule,
              message.channel.rateLimitPerUser ?? 0,
              Date.now()
            );
            if (nextSec !== message.channel.rateLimitPerUser) {
              await message.channel.setRateLimitPerUser(nextSec, 'NightBot Auto Slowmode').catch(() => null);
            }
          }
        }

        const deletedByAutomod = await runAutomodOnMessage(message);
        if (deletedByAutomod) return;

        const handledCmd = await handlePrefixMessage(message);
        if (!handledCmd) {
          await handleAutoReply(message, cfg);
        }
      } catch (err) {
        console.error('[NightBot] MessageCreate error:', err);
      }
    })
  );

  client.on(
    Events.InteractionCreate,
    safeListener('InteractionCreate', async (interaction) => {
      try {
        if (interaction.isChatInputCommand()) {
          await handleChatInputCommand(interaction);
        } else if (interaction.isAutocomplete()) {
          await handleSlashAutocomplete(interaction);
        } else if (interaction.isButton()) {
          if (interaction.customId.startsWith('nb_rr:')) {
            await handleReactionRoleButton(interaction);
          } else if (interaction.customId.startsWith('nb_sug_')) {
            await handleSuggestionInteraction(interaction);
          } else if (interaction.customId.startsWith('nb_rep_')) {
            await handleReportInteraction(interaction);
          }
        } else if (interaction.isUserContextMenuCommand() && interaction.guild) {
          const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
          if (!member) return;
          const cfg = await getGuildConfig(interaction.guild.id);
          await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => null);
          const cmdMap: Record<string, string> = {
            'Ban User': 'ban',
            'Mute User': 'mute',
            'View Modlogs': 'modlogs',
            'View Points': 'points',
            'Update Roblox': 'update',
          };
          const mapped = cmdMap[interaction.commandName];
          if (mapped) {
            await executeBuiltInCommand({
              guild: interaction.guild,
              member,
              channelId: interaction.channelId,
              authorId: interaction.user.id,
              authorTag: interaction.user.username,
              commandName: mapped,
              rawArgs: interaction.targetId,
              args: [interaction.targetId],
              config: cfg,
              repliedMessageAuthorId: null,
              alwaysRespond: true,
              reply: async (p: string | CommandReplyPayload) => {
                const body =
                  typeof p === 'string'
                    ? { content: p }
                    : p.embed
                      ? { embeds: [p.embed] }
                      : { content: p.content ?? 'Done.' };
                await interaction.editReply(body).catch(() => null);
              },
            });
          }
        } else if (interaction.isMessageContextMenuCommand() && interaction.guild) {
          const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
          if (!member) return;
          const cfg = await getGuildConfig(interaction.guild.id);
          await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => null);
          await executeBuiltInCommand({
            guild: interaction.guild,
            member,
            channelId: interaction.channelId,
            authorId: interaction.user.id,
            authorTag: interaction.user.username,
            commandName: 'report',
            rawArgs: `message ${interaction.targetId}`,
            args: ['message', interaction.targetId],
            config: cfg,
            repliedMessageAuthorId: null,
            alwaysRespond: true,
            reply: async (p: string | CommandReplyPayload) => {
              const body =
                typeof p === 'string'
                  ? { content: p }
                  : p.embed
                    ? { embeds: [p.embed] }
                    : { content: p.content ?? 'Reported.' };
              await interaction.editReply(body).catch(() => null);
            },
          });
        }
      } catch (err) {
        console.error('[NightBot] InteractionCreate error:', err);
      }
    })
  );

  client.on(
    Events.GuildMemberAdd,
    safeListener('GuildMemberAdd', async (member) => {
      const cfg = await getGuildConfig(member.guild.id);
      await handleMemberWelcomeJoin(member, cfg);
      await emitGuildLog({
        guild: member.guild,
        cfg,
        eventKey: 'memberJoin',
        title: 'Member Joined',
        description: `<@${member.id}> (**${member.user.username}**) joined. Account created <t:${Math.floor(member.user.createdTimestamp / 1000)}:R>.`,
      });
    })
  );

  client.on(
    Events.GuildMemberRemove,
    safeListener('GuildMemberRemove', async (member) => {
      const cfg = await getGuildConfig(member.guild.id);
      await handleMemberWelcomeLeave(member, false, cfg);
      await emitGuildLog({
        guild: member.guild,
        cfg,
        eventKey: 'memberLeave',
        title: 'Member Left',
        description: `<@${member.id}> (**${member.user?.username ?? member.id}**) left the server.`,
      });
    })
  );

  client.on(
    Events.GuildMemberUpdate,
    safeListener('GuildMemberUpdate', async (oldMem, newMem) => {
      const cfg = await getGuildConfig(newMem.guild.id);
      if (oldMem.pending && !newMem.pending) {
        await handleMemberWelcomeJoin(newMem, cfg);
      }
    })
  );

  client.on(
    Events.GuildBanAdd,
    safeListener('GuildBanAdd', async (ban) => {
      const cfg = await getGuildConfig(ban.guild.id);
      await emitGuildLog({
        guild: ban.guild,
        cfg,
        eventKey: 'memberBan',
        title: 'Member Banned',
        description: `<@${ban.user.id}> (${ban.user.username}) was banned. Reason: ${ban.reason ?? 'None'}`,
      });
    })
  );

  client.on(
    Events.GuildBanRemove,
    safeListener('GuildBanRemove', async (ban) => {
      const cfg = await getGuildConfig(ban.guild.id);
      await emitGuildLog({
        guild: ban.guild,
        cfg,
        eventKey: 'memberUnban',
        title: 'Member Unbanned',
        description: `<@${ban.user.id}> (${ban.user.username}) was unbanned.`,
      });
    })
  );

  client.on(
    Events.MessageUpdate,
    safeListener('MessageUpdate', async (oldMsg, newMsg) => {
      if (!newMsg.guild || newMsg.author?.bot) return;
      const cfg = await getGuildConfig(newMsg.guild.id);
      if (oldMsg.content === newMsg.content) return;
      await emitGuildLog({
        guild: newMsg.guild,
        cfg,
        eventKey: 'messageEdit',
        sourceChannelId: newMsg.channel.id,
        title: 'Message Edited',
        description: `**Author:** <@${newMsg.author?.id}>\n**Channel:** <#${newMsg.channel.id}>\n**Before:** ${(oldMsg.content ?? '[Uncached]').slice(0, 700)}\n**After:** ${(newMsg.content ?? '').slice(0, 700)}`,
      });
    })
  );

  client.on(
    Events.MessageDelete,
    safeListener('MessageDelete', async (message) => {
      if (!message.guild) return;
      const cfg = await getGuildConfig(message.guild.id);
      await handleLoggedMessageDelete(message, cfg);
    })
  );

  client.on(
    Events.MessageBulkDelete,
    safeListener('MessageBulkDelete', async (messages, channel) => {
      const guild = 'guild' in channel ? channel.guild : null;
      if (!guild) return;
      const cfg = await getGuildConfig(guild.id);
      const ids = [...messages.keys()];
      const cachedDocs = await MessageCacheModel.find({ _id: { $in: ids } }).lean<
        Array<{ _id: string; authorTag?: string; content?: string }>
      >();
      const mapById = new Map<string, { _id: string; authorTag?: string; content?: string }>(
        cachedDocs.map((d) => [d._id, d])
      );
      const lines = [...messages.values()]
        .reverse()
        .map((m) => {
          const cached = mapById.get(m.id);
          return `[${cached?.authorTag ?? m.author?.username ?? 'Unknown'}] ${m.content || cached?.content || '[Attachment/Embed]'}`;
        })
        .join('\n');

      await emitGuildLog({
        guild,
        cfg,
        eventKey: 'bulkMessageDelete',
        sourceChannelId: channel.id,
        title: 'Bulk Message Delete',
        description: `Deleted **${messages.size}** messages in <#${channel.id}>.`,
        attachmentText: { filename: `bulk-delete-${channel.id}.txt`, content: lines || 'No cached text available.' },
      });
    })
  );

  client.on(
    Events.VoiceStateUpdate,
    safeListener('VoiceStateUpdate', async (oldState, newState) => {
      const cfg = await getGuildConfig(newState.guild.id);
      if (!oldState.channelId && newState.channelId) {
        await emitGuildLog({
          guild: newState.guild,
          cfg,
          eventKey: 'voiceJoin',
          sourceChannelId: newState.channelId,
          title: 'Voice Join',
          description: `<@${newState.id}> joined <#${newState.channelId}>`,
        });
      } else if (oldState.channelId && !newState.channelId) {
        await emitGuildLog({
          guild: newState.guild,
          cfg,
          eventKey: 'voiceLeave',
          sourceChannelId: oldState.channelId,
          title: 'Voice Leave',
          description: `<@${newState.id}> left <#${oldState.channelId}>`,
        });
      } else if (oldState.channelId && newState.channelId && oldState.channelId !== newState.channelId) {
        await emitGuildLog({
          guild: newState.guild,
          cfg,
          eventKey: 'voiceSwitch',
          sourceChannelId: newState.channelId,
          title: 'Voice Switch',
          description: `<@${newState.id}> moved from <#${oldState.channelId}> to <#${newState.channelId}>`,
        });
      }
    })
  );

  client.on(
    Events.MessageReactionAdd,
    safeListener('MessageReactionAdd', async (reaction, user) => {
      if (user.bot || !reaction.message.guild) return;
      const cfg = await getGuildConfig(reaction.message.guild.id);
      if (reaction.partial) await reaction.fetch().catch(() => null);
      if (user.partial) await user.fetch().catch(() => null);
      await handleReactionRoleReaction(reaction as never, user as never, true);
      await handleStarboardReaction(reaction as never, user as never, cfg);
    })
  );

  client.on(
    Events.MessageReactionRemove,
    safeListener('MessageReactionRemove', async (reaction, user) => {
      if (user.bot || !reaction.message.guild) return;
      const cfg = await getGuildConfig(reaction.message.guild.id);
      if (reaction.partial) await reaction.fetch().catch(() => null);
      if (user.partial) await user.fetch().catch(() => null);
      await handleReactionRoleReaction(reaction as never, user as never, false);
      await handleStarboardReaction(reaction as never, user as never, cfg);
    })
  );

  client.on(
    Events.GuildCreate,
    safeListener('GuildCreate', async (guild) => {
      // Make sure a config document exists as soon as the bot joins.
      await getGuildConfig(guild.id);
      await markGuildsServed([guild.id], client.user!.id);
      await cancelGuildDataDeletion([guild.id]);
      console.log(`[NightBot] Joined guild ${guild.name} (${guild.id})`);
    })
  );

  client.on(
    Events.GuildDelete,
    safeListener('GuildDelete', async (guild) => {
      invalidateGuildConfig(guild.id);
      await scheduleGuildDataDeletion(guild.id, client.user!.id);
      console.log(`[NightBot] Removed from guild ${guild.id}; its data is deleted in 30 days`);
    })
  );

  const pruneTimer = setInterval(() => pruneAutomodState(automodState), 5 * 60_000);
  pruneTimer.unref?.();
}

export { isMemberAdmin };
