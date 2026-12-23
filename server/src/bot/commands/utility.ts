import { COMMAND_DURATION_BOUNDS, parseDuration } from '@nightbot/shared';
import type { TextChannel } from 'discord.js';
import { ScheduledTaskModel } from '../../db/models/System.js';
import { handleSuggestionSubmission } from '../plugins/suggestions.js';
import { handleReportSubmission } from '../plugins/reports.js';
import {
  buildNightEmbed,
  parseSnowflake,
  resolveGuildMember,
  type UnifiedCommandContext,
} from './helpers.js';

export async function executeUtilityCommand(ctx: UnifiedCommandContext): Promise<boolean> {
  const { commandName, args, guild, member } = ctx;

  switch (commandName) {
    case 'avatar': {
      if (args[0]?.toLowerCase() === 'server') {
        const icon = guild.iconURL({ size: 1024 });
        await ctx.reply(
          icon
            ? { embed: buildNightEmbed(`${guild.name} Icon`, `[Download Icon](${icon})`).setImage(icon) }
            : 'This server has no icon.'
        );
        return true;
      }
      const target = (await resolveGuildMember(guild, args[0])) ?? member;
      const url = target.displayAvatarURL({ size: 1024 });
      await ctx.reply({
        embed: buildNightEmbed(`${target.user.username}'s Avatar`, `[Open Full Size](${url})`).setImage(url),
      });
      return true;
    }

    case 'emojis': {
      const q = args.join(' ').toLowerCase();
      const emojis = [...guild.emojis.cache.values()].filter(
        (e) => !q || q === 'full' || (e.name ?? '').toLowerCase().includes(q)
      );
      const text = emojis
        .slice(0, 40)
        .map((e) => `${e.toString()} \`:${e.name}:\``)
        .join(' ');
      await ctx.reply({
        embed: buildNightEmbed(`Server Emojis (${emojis.length})`, text || 'No matching custom emojis.'),
      });
      return true;
    }

    case 'enlarge': {
      const raw = args[0] ?? '';
      const emojiMatch = /<(a)?:([a-zA-Z0-9_]+):(\d+)>/.exec(raw);
      if (emojiMatch) {
        const ext = emojiMatch[1] ? 'gif' : 'png';
        const url = `https://cdn.discordapp.com/emojis/${emojiMatch[3]}.${ext}?size=512`;
        await ctx.reply({ embed: buildNightEmbed(`:${emojiMatch[2]}:`, `[Download Emoji](${url})`).setImage(url) });
        return true;
      }
      const roleId = parseSnowflake(raw);
      const role = roleId ? guild.roles.cache.get(roleId) : null;
      if (role?.iconURL()) {
        await ctx.reply({ embed: buildNightEmbed(`${role.name} Icon`, 'Role Icon').setImage(role.iconURL()!) });
        return true;
      }
      await ctx.reply('Provide a custom emoji or a role with an icon.');
      return true;
    }

    case 'membercount': {
      const total = guild.memberCount;
      const bots = guild.members.cache.filter((m) => m.user.bot).size;
      await ctx.reply({
        embed: buildNightEmbed(
          `${guild.name} Member Count`,
          `**Total Members:** ${total}\n**Cached Humans:** ${Math.max(0, total - bots)}\n**Cached Bots:** ${bots}`
        ),
      });
      return true;
    }

    case 'serverinfo': {
      await ctx.reply({
        embed: buildNightEmbed(
          guild.name,
          `**Owner:** <@${guild.ownerId}>\n**Members:** ${guild.memberCount}\n**Channels:** ${guild.channels.cache.size}\n**Roles:** ${guild.roles.cache.size}\n**Boosts:** ${guild.premiumSubscriptionCount ?? 0} (Tier ${guild.premiumTier})\n**Created:** <t:${Math.floor(guild.createdTimestamp / 1000)}:F>`
        ),
      });
      return true;
    }

    case 'whois': {
      const target = (await resolveGuildMember(guild, args[0])) ?? member;
      const roles = [...target.roles.cache.values()]
        .filter((r) => r.id !== guild.id)
        .sort((a, b) => b.position - a.position)
        .slice(0, 15)
        .map((r) => `<@&${r.id}>`);
      await ctx.reply({
        embed: buildNightEmbed(
          `${target.user.username} (${target.id})`,
          `**Display Name:** ${target.displayName}\n**Account Created:** <t:${Math.floor(target.user.createdTimestamp / 1000)}:R>\n**Joined Server:** ${target.joinedTimestamp ? `<t:${Math.floor(target.joinedTimestamp / 1000)}:R>` : 'Unknown'}\n**Roles (${roles.length}):** ${roles.join(' ') || 'None'}`
        ).setThumbnail(target.displayAvatarURL()),
      });
      return true;
    }

    case 'roleinfo': {
      const roleId = parseSnowflake(args[0]);
      const role = roleId
        ? guild.roles.cache.get(roleId)
        : guild.roles.cache.find((r) => r.name.toLowerCase() === args.join(' ').toLowerCase());
      if (!role) {
        await ctx.reply('Specify a valid role mention, ID, or name.');
        return true;
      }
      await ctx.reply({
        embed: buildNightEmbed(
          `Role: ${role.name}`,
          `**ID:** \`${role.id}\`\n**Color:** ${role.hexColor}\n**Members:** ${role.members.size}\n**Position:** ${role.position}\n**Hoisted:** ${role.hoist}\n**Mentionable:** ${role.mentionable}`,
          role.hexColor !== '#000000' ? role.hexColor : undefined
        ),
      });
      return true;
    }

    case 'quote': {
      const raw = args[0] ?? '';
      const urlMatch = /channels\/\d+\/(\d+)\/(\d+)/.exec(raw);
      const chId = urlMatch ? urlMatch[1] : ctx.channelId;
      const msgId = urlMatch ? urlMatch[2] : parseSnowflake(raw);
      if (!msgId) {
        await ctx.reply('Provide a message URL or message ID to quote.');
        return true;
      }
      const ch = await guild.channels.fetch(chId).catch(() => null);
      if (!ch || !ch.isTextBased() || ch.isDMBased()) return true;
      const msg = await (ch as TextChannel).messages.fetch(msgId).catch(() => null);
      if (!msg) {
        await ctx.reply('Message not found.');
        return true;
      }
      await ctx.reply({
        embed: buildNightEmbed(
          `Quoted from #${'name' in ch && ch.name ? ch.name : 'channel'}`,
          `${msg.content || '[Embed/Attachment]'}\n\n[Jump to Original](${msg.url})`
        ).setAuthor({ name: msg.author.username, iconURL: msg.author.displayAvatarURL() }),
      });
      return true;
    }

    case 'remindme': {
      // With a duration option this is always a new reminder, even if its text is "list".
      const sub = ctx.explicitDuration ? undefined : args[0]?.toLowerCase();
      if (sub === 'list') {
        const list = await ScheduledTaskModel.find({
          kind: 'personal_reminder',
          targetId: ctx.authorId,
          status: 'pending',
        })
          .sort({ executeAt: 1 })
          .limit(10)
          .lean();
        await ctx.reply({
          embed: buildNightEmbed(
            'Your Active Reminders',
            list.length > 0
              ? list
                  .map(
                    (r) =>
                      `\`${String(r._id).slice(-6)}\` <t:${Math.floor(new Date(r.executeAt).getTime() / 1000)}:R> — ${(r.payload as { text?: string })?.text ?? ''}`
                  )
                  .join('\n')
              : 'You have no pending reminders.'
          ),
        });
        return true;
      }
      if (sub === 'remove' || sub === 'delete') {
        const idSuffix = args[1];
        const mine = await ScheduledTaskModel.find({
          kind: 'personal_reminder',
          targetId: ctx.authorId,
          status: 'pending',
        });
        const match = mine.find((m) => String(m._id).endsWith(idSuffix ?? ''));
        if (!match) {
          await ctx.reply('Reminder ID not found.');
          return true;
        }
        match.status = 'cancelled';
        await match.save();
        await ctx.reply('Removed reminder.');
        return true;
      }

      const input = args.join(' ');
      const parsed = args[0] ? parseDuration(ctx.explicitDuration ?? input, COMMAND_DURATION_BOUNDS.remindme) : null;
      const text = (ctx.explicitDuration ? input : (parsed?.remainder ?? '')).trim();
      if (!parsed || parsed.error || !text) {
        await ctx.reply('Usage: `remindme <duration> <text>` (between 1m and 1y) or `remindme list`.');
        return true;
      }
      const when = new Date(Date.now() + parsed.durationMs);
      await ScheduledTaskModel.create({
        kind: 'personal_reminder',
        guildId: guild.id,
        targetId: ctx.authorId,
        channelId: ctx.channelId,
        payload: { text, messageUrl: ctx.sourceMessage?.url },
        executeAt: when,
      });
      await ctx.reply(`I’ll remind you <t:${Math.floor(when.getTime() / 1000)}:R>: ${text}`);
      return true;
    }

    case 'suggest': {
      await handleSuggestionSubmission(ctx);
      return true;
    }

    case 'report': {
      await handleReportSubmission(ctx);
      return true;
    }

    default:
      return false;
  }
}
