import { setAfk } from '../../services/tools/afk.js';
import { HIGHLIGHT_LIMITS, saveWords, wordsOf } from '../../services/tools/highlights.js';
import { COMMAND_DURATION_BOUNDS, parseDuration } from '@nightbot/shared';
import type { TextChannel } from 'discord.js';
import { ScheduledTaskModel } from '../../db/models/System.js';
import { handleSuggestionSubmission } from '../plugins/suggestions.js';
import { handleReportSubmission } from '../plugins/reports.js';
import { buildNightEmbed, parseSnowflake, resolveGuildMember, type UnifiedCommandContext } from './helpers.js';
import { tr, yesNo } from '../../i18n/index.js';

export async function executeUtilityCommand(ctx: UnifiedCommandContext): Promise<boolean> {
  const { commandName, args, guild, member } = ctx;

  switch (commandName) {
    case 'afk': {
      await setAfk(guild.id, member.id, ctx.rawArgs);
      await ctx.reply({ content: tr(ctx.config, 'You are AFK now. It ends when you next write.'), ephemeral: true });
      return true;
    }

    case 'highlight': {
      const answer = async (content: string) => {
        await ctx.reply({ content, ephemeral: true });
        return true;
      };
      const action = args[0]?.toLowerCase();
      const word = args.slice(1).join(' ').trim().toLowerCase();
      const words = await wordsOf(guild.id, member.id);
      if (action === 'add') {
        if (word.length < HIGHLIGHT_LIMITS.MIN || word.length > HIGHLIGHT_LIMITS.MAX) {
          return answer(tr(ctx.config, 'A word needs 2 to 30 letters.'));
        }
        if (words.includes(word)) return answer(tr(ctx.config, 'You already watch this word.'));
        if (words.length >= HIGHLIGHT_LIMITS.WORDS) {
          return answer(tr(ctx.config, 'You can watch 10 words. Remove one first.'));
        }
        await saveWords(guild.id, member.id, [...words, word]);
        return answer(tr(ctx.config, 'Added. Keep your DMs from this server open to get the messages.'));
      }
      if (action === 'remove') {
        if (!words.includes(word)) return answer(tr(ctx.config, 'You do not watch this word.'));
        await saveWords(
          guild.id,
          member.id,
          words.filter((w) => w !== word)
        );
        return answer(tr(ctx.config, 'Removed.'));
      }
      if (action === 'clear') {
        await saveWords(guild.id, member.id, []);
        return answer(tr(ctx.config, 'Removed all your words.'));
      }
      if (action === 'list') {
        return answer(
          words.length
            ? tr(ctx.config, 'Your words: {words}', { words: words.join(', ') })
            : tr(ctx.config, 'You watch no word yet.')
        );
      }
      return answer(tr(ctx.config, 'Usage: `highlight add|remove <word>`, `highlight list`, or `highlight clear`.'));
    }

    case 'avatar': {
      if (args[0]?.toLowerCase() === 'server') {
        const icon = guild.iconURL({ size: 1024 });
        await ctx.reply(
          icon
            ? {
                embed: buildNightEmbed(
                  tr(ctx.config, '{name} Icon', { name: guild.name }),
                  tr(ctx.config, '[Download Icon]({icon})', { icon })
                ).setImage(icon),
              }
            : tr(ctx.config, 'This server has no icon.')
        );
        return true;
      }
      const target = (await resolveGuildMember(guild, args[0])) ?? member;
      const url = target.displayAvatarURL({ size: 1024 });
      await ctx.reply({
        embed: buildNightEmbed(
          tr(ctx.config, "{username}'s Avatar", { username: target.user.username }),
          tr(ctx.config, '[Open Full Size]({url})', { url })
        ).setImage(url),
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
        embed: buildNightEmbed(
          tr(ctx.config, 'Server Emojis ({count})', { count: emojis.length }),
          text || tr(ctx.config, 'No matching custom emojis.')
        ),
      });
      return true;
    }

    case 'enlarge': {
      const raw = args[0] ?? '';
      const emojiMatch = /<(a)?:([a-zA-Z0-9_]+):(\d+)>/.exec(raw);
      if (emojiMatch) {
        const ext = emojiMatch[1] ? 'gif' : 'png';
        const url = `https://cdn.discordapp.com/emojis/${emojiMatch[3]}.${ext}?size=512`;
        await ctx.reply({
          embed: buildNightEmbed(`:${emojiMatch[2]}:`, tr(ctx.config, '[Download Emoji]({url})', { url })).setImage(
            url
          ),
        });
        return true;
      }
      const roleId = parseSnowflake(raw);
      const role = roleId ? guild.roles.cache.get(roleId) : null;
      if (role?.iconURL()) {
        await ctx.reply({
          embed: buildNightEmbed(
            tr(ctx.config, '{name} Icon', { name: role.name }),
            tr(ctx.config, 'Role Icon')
          ).setImage(role.iconURL()!),
        });
        return true;
      }
      await ctx.reply(tr(ctx.config, 'Provide a custom emoji or a role with an icon.'));
      return true;
    }

    case 'membercount': {
      const total = guild.memberCount;
      const bots = guild.members.cache.filter((m) => m.user.bot).size;
      await ctx.reply({
        embed: buildNightEmbed(
          tr(ctx.config, '{name} Member Count', { name: guild.name }),
          tr(ctx.config, '**Total Members:** {total}\n**Cached Humans:** {value}\n**Cached Bots:** {bots}', {
            total,
            value: Math.max(0, total - bots),
            bots,
          })
        ),
      });
      return true;
    }

    case 'serverinfo': {
      await ctx.reply({
        embed: buildNightEmbed(
          guild.name,
          tr(
            ctx.config,
            '**Owner:** <@{ownerId}>\n**Members:** {memberCount}\n**Channels:** {count}\n**Roles:** {count2}\n**Boosts:** {premiumSubscriptionCount} (Tier {premiumTier})\n**Created:** <t:{time}:F>',
            {
              ownerId: guild.ownerId,
              memberCount: guild.memberCount,
              count: guild.channels.cache.size,
              count2: guild.roles.cache.size,
              premiumSubscriptionCount: guild.premiumSubscriptionCount ?? 0,
              premiumTier: guild.premiumTier,
              time: Math.floor(guild.createdTimestamp / 1000),
            }
          )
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
          tr(
            ctx.config,
            '**Display Name:** {displayName}\n**Account Created:** <t:{time}:R>\n**Joined Server:** {time2}\n**Roles ({count}):** {value}',
            {
              displayName: target.displayName,
              time: Math.floor(target.user.createdTimestamp / 1000),
              time2: target.joinedTimestamp
                ? `<t:${Math.floor(target.joinedTimestamp / 1000)}:R>`
                : tr(ctx.config, 'Unknown'),
              count: roles.length,
              value: roles.join(' ') || tr(ctx.config, 'None'),
            }
          )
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
        await ctx.reply(tr(ctx.config, 'Specify a valid role mention, ID, or name.'));
        return true;
      }
      await ctx.reply({
        embed: buildNightEmbed(
          tr(ctx.config, 'Role: {name}', { name: role.name }),
          tr(
            ctx.config,
            '**ID:** `{role}`\n**Color:** {hexColor}\n**Members:** {count}\n**Position:** {position}\n**Hoisted:** {hoist}\n**Mentionable:** {mentionable}',
            {
              role: role.id,
              hexColor: role.hexColor,
              count: role.members.size,
              position: role.position,
              hoist: yesNo(ctx.config, role.hoist),
              mentionable: yesNo(ctx.config, role.mentionable),
            }
          ),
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
        await ctx.reply(tr(ctx.config, 'Provide a message URL or message ID to quote.'));
        return true;
      }
      const ch = await guild.channels.fetch(chId).catch(() => null);
      if (!ch || !ch.isTextBased() || ch.isDMBased()) return true;
      const msg = await (ch as TextChannel).messages.fetch(msgId).catch(() => null);
      if (!msg) {
        await ctx.reply(tr(ctx.config, 'Message not found.'));
        return true;
      }
      await ctx.reply({
        embed: buildNightEmbed(
          tr(ctx.config, 'Quoted from #{channel}', { channel: 'name' in ch && ch.name ? ch.name : ch.id }),
          tr(ctx.config, '{content}\n\n[Jump to Message]({url})', {
            content: msg.content || tr(ctx.config, '[Embed/Attachment]'),
            url: msg.url,
          })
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
            tr(ctx.config, 'Your Active Reminders'),
            list.length > 0
              ? list
                  .map(
                    (r) =>
                      `\`${String(r._id).slice(-6)}\` <t:${Math.floor(new Date(r.executeAt).getTime() / 1000)}:R> — ${(r.payload as { text?: string })?.text ?? ''}`
                  )
                  .join('\n')
              : tr(ctx.config, 'You have no pending reminders.')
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
          await ctx.reply(tr(ctx.config, 'Reminder ID not found.'));
          return true;
        }
        match.status = 'cancelled';
        await match.save();
        await ctx.reply(tr(ctx.config, 'Removed reminder.'));
        return true;
      }

      const input = args.join(' ');
      const parsed = args[0] ? parseDuration(ctx.explicitDuration ?? input, COMMAND_DURATION_BOUNDS.remindme) : null;
      const text = (ctx.explicitDuration ? input : (parsed?.remainder ?? '')).trim();
      if (!parsed || parsed.error || !text) {
        await ctx.reply(tr(ctx.config, 'Usage: `remindme <duration> <text>` (between 1m and 1y) or `remindme list`.'));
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
      await ctx.reply(
        tr(ctx.config, 'I’ll remind you <t:{time}:R>: {text}', { time: Math.floor(when.getTime() / 1000), text })
      );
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
