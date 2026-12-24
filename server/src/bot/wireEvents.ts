import { Events, MessageFlags, type Client } from 'discord.js';
import { MessageCacheModel } from '../db/models/System.js';
import { getGuildConfig, invalidateGuildConfig } from '../services/guildConfigCache.js';
import { cancelGuildDataDeletion, markGuildsServed, scheduleGuildDataDeletion } from '../services/guildDataService.js';
import {
  executeBuiltInCommand,
  handleChatInputCommand,
  handleSlashAutocomplete,
  handlePrefixMessage,
} from './commands/dispatcher.js';
import { isMemberAdmin, isMemberMod, type CommandReplyPayload } from './commands/helpers.js';
import {
  automodState,
  pruneAutomodState,
  runAutomodOnMessage,
  runGhostMentionCheck,
} from './plugins/automodActions.js';
import { handleAutoReply } from './plugins/autoReply.js';
import { autoSlowmodeController } from './plugins/autoSlowmode.js';
import { cacheMessageSnapshot, emitGuildLog, handleLoggedMessageDelete, roleIdsOf } from './plugins/logging.js';
import { safeListener } from './safeListener.js';
import { handleReactionRoleButton, handleReactionRoleReaction } from './plugins/reactionRoles.js';
import { wireServerLogs } from './plugins/serverLogs.js';
import { handleReportInteraction } from './plugins/reports.js';
import { handleStarboardReaction } from './plugins/starboard.js';
import { handleSuggestionInteraction } from './plugins/suggestions.js';
import { handleMemberWelcomeJoin, handleMemberWelcomeLeave } from './plugins/welcome.js';

type FlaggedMessage = {
  partial: boolean;
  editedTimestamp: number | null;
  flags: { has: (flag: MessageFlags) => boolean } | null;
};

/** Publishing an announcement arrives as an edit that adds the "crossposted" flag. */
export function wasJustPublished(before: FlaggedMessage, after: FlaggedMessage): boolean {
  if (!after.flags?.has(MessageFlags.Crossposted)) return false;
  // For a message NightBot never saw, an edit time means it was published earlier and is now being edited.
  if (before.partial) return after.editedTimestamp === null;
  return !before.flags?.has(MessageFlags.Crossposted);
}

export function wireBotEvents(client: Client): void {
  wireServerLogs(client);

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

        const deletedByAutomod = await runAutomodOnMessage(message, cfg);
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
        memberRoleIds: member.partial ? undefined : roleIdsOf(member),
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
      if (!newMsg.guild) return;
      const cfg = await getGuildConfig(newMsg.guild.id);
      if (wasJustPublished(oldMsg, newMsg)) {
        await emitGuildLog({
          guild: newMsg.guild,
          cfg,
          eventKey: 'messagePublish',
          sourceChannelId: newMsg.channel.id,
          title: 'Announcement Published',
          description: `**Author:** <@${newMsg.author?.id}>\n**Channel:** <#${newMsg.channel.id}>\n[Jump to Message](${newMsg.url})`,
        });
      }
      if (newMsg.author?.bot) return;
      if (oldMsg.content === newMsg.content) return;
      await emitGuildLog({
        guild: newMsg.guild,
        cfg,
        eventKey: 'messageEdit',
        sourceChannelId: newMsg.channel.id,
        memberRoleIds: roleIdsOf(newMsg.member),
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
      await runGhostMentionCheck(message, cfg);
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
          memberRoleIds: roleIdsOf(newState.member),
          title: 'Voice Join',
          description: `<@${newState.id}> joined <#${newState.channelId}>`,
        });
      } else if (oldState.channelId && !newState.channelId) {
        await emitGuildLog({
          guild: newState.guild,
          cfg,
          eventKey: 'voiceLeave',
          sourceChannelId: oldState.channelId,
          memberRoleIds: roleIdsOf(oldState.member),
          title: 'Voice Leave',
          description: `<@${newState.id}> left <#${oldState.channelId}>`,
        });
      } else if (oldState.channelId && newState.channelId && oldState.channelId !== newState.channelId) {
        await emitGuildLog({
          guild: newState.guild,
          cfg,
          eventKey: 'voiceSwitch',
          sourceChannelId: newState.channelId,
          memberRoleIds: roleIdsOf(newState.member),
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
