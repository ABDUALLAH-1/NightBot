import { forgetAfk, handleAfkMessage } from '../services/tools/afk.js';
import { handleHighlights, saveWords } from '../services/tools/highlights.js';
import { Events, MessageFlags, type Client } from 'discord.js';
import { MessageCacheModel } from '../db/models/System.js';
import { getGuildConfig, invalidateGuildConfig } from '../services/guildConfigCache.js';
import { cancelGuildDataDeletion, markGuildsServed, scheduleGuildDataDeletion } from '../services/guildDataService.js';
import { removeBirthday } from '../services/birthdayService.js';
import { endInvite, forgetInviteCounts, onInviteCreated, onInviteDeleted } from '../services/inviteTracker.js';
import { forgetSubscriber } from '../services/nightNewsSubscribers.js';
import { setInServer } from '../services/levelStore.js';
import { forgetTempVoice, handleVoiceMove } from '../services/tempVoice.js';
import { endTicketOfChannel, noteOpenerLeft } from '../services/ticketService.js';
import { handlePrefixMessage } from './commands/dispatcher.js';
import { isMemberMod } from './commands/helpers.js';
import { routeInteraction } from './interactionRouter.js';
import { handleMemberJoin, handleScreeningPassed } from './memberJoin.js';
import { watchAuditLog } from './plugins/antiNuke.js';
import { handleHoneypotMessage } from './plugins/honeypot.js';
import { needsJoinVerification } from './plugins/joinVerification.js';
import { wasRemovedByRaid } from './plugins/raid.js';
import {
  automodState,
  pruneAutomodState,
  runAutomodOnMessage,
  runGhostMentionCheck,
} from './plugins/automodActions.js';
import { handleAutoReply } from './plugins/autoReply.js';
import { autoSlowmodeController } from './plugins/autoSlowmode.js';
import { cacheMessageSnapshot, emitGuildLog, handleLoggedMessageDelete, roleIdsOf } from './plugins/logging.js';
import { awardMessageXp, takeBackMessageXp } from './plugins/levels.js';
import { awardMessageCoins, takeBackMessageCoins } from './plugins/economy.js';
import { safeListener } from './safeListener.js';
import { handleReactionRoleReaction } from './plugins/reactionRoles.js';
import { wireServerLogs } from './plugins/serverLogs.js';
import { handleStarboardReaction } from './plugins/starboard.js';
import { handleMemberWelcomeLeave, noteBan } from './plugins/welcome.js';
import { tr } from '../i18n/index.js';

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
        if (await handleHoneypotMessage(message, cfg)) return;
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
              await message.channel.setRateLimitPerUser(nextSec, tr(cfg, 'Slowmode')).catch(() => null);
            }
          }
        }

        const deletedByAutomod = await runAutomodOnMessage(message, cfg);
        if (deletedByAutomod) return;

        const note = (what: string) => (err: unknown) => console.error(`[NightBot] ${what} failed:`, err);
        // Before the commands, so that setting AFK is not ended by its own message.
        await handleAfkMessage(message, cfg).catch(note('AFK'));
        const handledCmd = await handlePrefixMessage(message);
        if (!handledCmd) {
          await awardMessageXp(message, cfg).catch((err) => console.error('[NightBot] Could not give XP:', err));
          awardMessageCoins(message, cfg);
          await handleAutoReply(message, cfg);
          void handleHighlights(message, cfg).catch(note('Highlights'));
        }
      } catch (err) {
        console.error('[NightBot] MessageCreate error:', err);
      }
    })
  );

  client.on(Events.GuildAuditLogEntryCreate, safeListener('GuildAuditLogEntryCreate (anti-nuke)', watchAuditLog));

  client.on(
    Events.ChannelDelete,
    safeListener('ChannelDelete (tickets, voice)', async (channel) => {
      if (channel.isDMBased()) return;
      if (channel.isVoiceBased()) await forgetTempVoice(channel.id);
      await endTicketOfChannel(channel.guild.id, channel.id, await getGuildConfig(channel.guild.id));
    })
  );

  // A fresh connection, not a resumed one: joins in between were missed.
  client.on(
    Events.ShardReady,
    safeListener('ShardReady (tracker)', async () => forgetInviteCounts())
  );
  client.on(
    Events.InviteCreate,
    safeListener('InviteCreate (tracker)', async (invite) => onInviteCreated(invite))
  );
  client.on(
    Events.InviteDelete,
    safeListener('InviteDelete (tracker)', async (invite) => onInviteDeleted(invite))
  );

  client.on(Events.InteractionCreate, safeListener('InteractionCreate', routeInteraction));

  client.on(
    Events.GuildMemberAdd,
    safeListener('GuildMemberAdd', async (member) => {
      const cfg = await getGuildConfig(member.guild.id);
      await handleMemberJoin(member, cfg);
    })
  );

  client.on(
    Events.GuildMemberRemove,
    safeListener('GuildMemberRemove', async (member) => {
      // Also for a Raid: its first accounts were let in before it was noticed.
      await endInvite(member.guild.id, member.id);
      await forgetAfk(member.guild.id, member.id);
      await forgetSubscriber(member.guild.id, member.id);
      await saveWords(member.guild.id, member.id, []);
      if (wasRemovedByRaid(member.guild.id, member.id)) return;
      const cfg = await getGuildConfig(member.guild.id);
      await removeBirthday(member.guild, member.id, cfg);
      // Nobody welcomed them, so there is nobody to say goodbye to.
      if (!needsJoinVerification(member, cfg)) await handleMemberWelcomeLeave(member, cfg);
      await setInServer(member.guild.id, member.id, false);
      await noteOpenerLeft(member.guild, member.id, member.user?.username ?? member.id, cfg);
      await emitGuildLog({
        guild: member.guild,
        cfg,
        eventKey: 'memberLeave',
        memberRoleIds: member.partial ? undefined : roleIdsOf(member),
        title: tr(cfg, 'Member Left'),
        description: tr(cfg, '<@{member}> (**{username}**) left the server.', {
          member: member.id,
          username: member.user?.username ?? member.id,
        }),
      });
    })
  );

  client.on(
    Events.GuildMemberUpdate,
    safeListener('GuildMemberUpdate', async (oldMem, newMem) => {
      if (!oldMem.pending || newMem.pending) return;
      await handleScreeningPassed(oldMem, newMem, await getGuildConfig(newMem.guild.id));
    })
  );

  client.on(
    Events.GuildBanAdd,
    safeListener('GuildBanAdd', async (ban) => {
      noteBan(ban.guild.id, ban.user.id);
      const cfg = await getGuildConfig(ban.guild.id);
      await emitGuildLog({
        guild: ban.guild,
        cfg,
        eventKey: 'memberBan',
        title: tr(cfg, 'Member Banned'),
        description: tr(cfg, '<@{user}> ({username}) was banned. Reason: {reason}', {
          user: ban.user.id,
          username: ban.user.username,
          reason: ban.reason ?? tr(cfg, 'None'),
        }),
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
        title: tr(cfg, 'Member Unbanned'),
        description: tr(cfg, '<@{user}> ({username}) was unbanned.', {
          user: ban.user.id,
          username: ban.user.username,
        }),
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
          title: tr(cfg, 'Announcement Published'),
          description: tr(cfg, '**Author:** <@{author}>\n**Channel:** <#{channel}>\n[Jump to Message]({url})', {
            author: newMsg.author?.id,
            channel: newMsg.channel.id,
            url: newMsg.url,
          }),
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
        title: tr(cfg, 'Message Edited'),
        description: tr(
          cfg,
          '**Author:** <@{author}>\n**Channel:** <#{channel}>\n**Before:** {before}\n**After:** {after}',
          {
            author: newMsg.author?.id,
            channel: newMsg.channel.id,
            before: (oldMsg.content ?? tr(cfg, '[Unavailable / Uncached]')).slice(0, 700),
            after: (newMsg.content ?? '').slice(0, 700),
          }
        ),
      });
    })
  );

  client.on(
    Events.MessageDelete,
    safeListener('MessageDelete', async (message) => {
      if (!message.guild) return;
      await takeBackMessageXp([message.id]);
      await takeBackMessageCoins([message.id]);
      const cfg = await getGuildConfig(message.guild.id);
      // Side by side: both wait a moment for Discord, and neither may stop the other.
      await Promise.all([runGhostMentionCheck(message, cfg), handleLoggedMessageDelete(message, cfg)]);
    })
  );

  client.on(
    Events.MessageBulkDelete,
    safeListener('MessageBulkDelete', async (messages, channel) => {
      const guild = 'guild' in channel ? channel.guild : null;
      if (!guild) return;
      const cfg = await getGuildConfig(guild.id);
      const ids = [...messages.keys()];
      await takeBackMessageXp(ids);
      await takeBackMessageCoins(ids);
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
          return `[${cached?.authorTag ?? m.author?.username ?? tr(cfg, 'Unknown')}] ${m.content || cached?.content || tr(cfg, '[Embed/Attachment]')}`;
        })
        .join('\n');

      await emitGuildLog({
        guild,
        cfg,
        eventKey: 'bulkMessageDelete',
        sourceChannelId: channel.id,
        title: tr(cfg, 'Messages Deleted in Bulk'),
        description: tr(cfg, 'Deleted **{count}** messages in <#{channel}>.', {
          count: messages.size,
          channel: channel.id,
        }),
        attachmentText: {
          filename: `bulk-delete-${channel.id}.txt`,
          content: lines || tr(cfg, 'No cached text available.'),
        },
      });
    })
  );

  client.on(
    Events.VoiceStateUpdate,
    safeListener('VoiceStateUpdate (temporary channels)', async (before, after) =>
      handleVoiceMove(before, after, await getGuildConfig(after.guild.id))
    )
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
          title: tr(cfg, 'Voice Channel Joined'),
          description: tr(cfg, '<@{member}> joined <#{channelId}>', {
            member: newState.id,
            channelId: newState.channelId,
          }),
        });
      } else if (oldState.channelId && !newState.channelId) {
        await emitGuildLog({
          guild: newState.guild,
          cfg,
          eventKey: 'voiceLeave',
          sourceChannelId: oldState.channelId,
          memberRoleIds: roleIdsOf(oldState.member),
          title: tr(cfg, 'Voice Channel Left'),
          description: tr(cfg, '<@{member}> left <#{channelId}>', {
            member: newState.id,
            channelId: oldState.channelId,
          }),
        });
      } else if (oldState.channelId && newState.channelId && oldState.channelId !== newState.channelId) {
        await emitGuildLog({
          guild: newState.guild,
          cfg,
          eventKey: 'voiceSwitch',
          sourceChannelId: newState.channelId,
          memberRoleIds: roleIdsOf(newState.member),
          title: tr(cfg, 'Voice Channel Switched'),
          description: tr(cfg, '<@{member}> moved from <#{from}> to <#{to}>', {
            member: newState.id,
            from: oldState.channelId,
            to: newState.channelId,
          }),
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
