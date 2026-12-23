import { PermissionsBitField, type TextChannel } from 'discord.js';
import { PLUGINS_REGISTRY, type AutomodFilterKey } from '@nightbot/shared';
import { evaluateAutomodMessage, type AutomodRuntimeState } from '../plugins/automodEngine.js';
import { updateGuildConfig } from '../../services/guildConfigCache.js';
import { assertRoleSafety } from '../../services/permissionService.js';
import {
  buildNightEmbed,
  dashboardUrlForGuild,
  isMemberAdmin,
  parseSnowflake,
  resolveGuildMember,
  type UnifiedCommandContext,
} from './helpers.js';

const testState: AutomodRuntimeState = {
  userMessageTimestamps: new Map(),
  recentChannelMessages: new Map(),
};

export async function executeAdminCommand(ctx: UnifiedCommandContext): Promise<boolean> {
  const { commandName, args, config, guild, member } = ctx;
  const actorIsOwner = member.id === guild.ownerId;
  const actorIsAdmin = isMemberAdmin(member);
  const botHighestPos = guild.members.me?.roles.highest.position ?? 0;

  switch (commandName) {
    case 'prefix': {
      const next = args[0];
      if (!next) {
        await ctx.reply(`Current server prefix is \`${config.core.prefix}\``);
        return true;
      }
      if (!actorIsAdmin) {
        await ctx.reply('Only server administrators can change the prefix.');
        return true;
      }
      if (next.length > 5) {
        await ctx.reply('Prefix must be 5 characters or fewer.');
        return true;
      }
      await updateGuildConfig(guild.id, { $set: { 'core.prefix': next } });
      await ctx.reply(`Updated NightBot prefix to \`${next}\`.`);
      return true;
    }

    case 'dashboard': {
      const q = args.join(' ').trim().toLowerCase();
      if (!q) {
        await ctx.reply(`Open NightBot Dashboard: ${dashboardUrlForGuild(guild.id)}`);
        return true;
      }
      const match = PLUGINS_REGISTRY.find((p) => p.slug.includes(q) || p.defaultName.toLowerCase().includes(q));
      await ctx.reply(
        match
          ? `**${match.defaultName} Settings:** ${dashboardUrlForGuild(guild.id, `/${match.slug}`)}`
          : `NightBot Dashboard: ${dashboardUrlForGuild(guild.id)}`
      );
      return true;
    }

    case 'diagnose': {
      const me = guild.members.me;
      const missing: string[] = [];
      if (!me?.permissions.has(PermissionsBitField.Flags.ManageRoles)) missing.push('Manage Roles');
      if (!me?.permissions.has(PermissionsBitField.Flags.ManageMessages)) missing.push('Manage Messages');
      if (!me?.permissions.has(PermissionsBitField.Flags.ModerateMembers)) missing.push('Timeout Members');
      if (!me?.permissions.has(PermissionsBitField.Flags.BanMembers)) missing.push('Ban Members');
      const enabledCount = Object.values(config.enabledPlugins ?? {}).filter(Boolean).length;
      await ctx.reply({
        embed: buildNightEmbed(
          'NightBot Diagnostics',
          `**Bot Highest Role Position:** ${botHighestPos}\n**Enabled Plugins:** ${enabledCount}/${PLUGINS_REGISTRY.length}\n**Missing Core Permissions:** ${missing.length > 0 ? missing.join(', ') : 'None (Healthy)'}`
        ),
      });
      return true;
    }

    case 'listmods': {
      const roles = config.moderation.moderatorRoles
        .map((id) => (guild.roles.cache.has(id) ? `<@&${id}>` : `\`${id}\``))
        .join(', ');
      await ctx.reply({
        embed: buildNightEmbed('Configured Moderator Roles', roles || 'No explicit moderator roles configured yet.'),
      });
      return true;
    }

    case 'nick': {
      const target = await resolveGuildMember(guild, args[0]);
      if (!target) {
        await ctx.reply('Specify a member (or NightBot) to rename.');
        return true;
      }
      const nextNick = args.slice(1).join(' ').trim() || null;
      if (!target.manageable) {
        await ctx.reply('NightBot cannot change that member’s nickname due to role hierarchy.');
        return true;
      }
      await target.setNickname(nextNick, `Changed by ${ctx.authorTag}`);
      await ctx.reply(
        nextNick ? `Changed <@${target.id}> nickname to **${nextNick}**.` : `Cleared <@${target.id}> nickname.`
      );
      return true;
    }

    case 'addrole': {
      const name = args[0];
      if (!name) {
        await ctx.reply('Usage: `addrole <name> [#hexColor]`');
        return true;
      }
      const color = /^#?[0-9a-f]{6}$/i.test(args[1] ?? '') ? (`#${args[1].replace('#', '')}` as const) : undefined;
      const created = await guild.roles.create({
        name: name.slice(0, 100),
        color: color ? Number.parseInt(color.slice(1), 16) : undefined,
        reason: `Created by ${ctx.authorTag}`,
      });
      await ctx.reply(`Created role <@&${created.id}> (${created.name}).`);
      return true;
    }

    case 'delrole': {
      const roleId = parseSnowflake(args[0]);
      const targetRole = roleId
        ? guild.roles.cache.get(roleId)
        : guild.roles.cache.find((r) => r.name.toLowerCase() === args.join(' ').toLowerCase());
      if (!targetRole) {
        await ctx.reply('Role not found.');
        return true;
      }
      const safety = assertRoleSafety({
        actorIsAdmin,
        actorIsOwner,
        actorHighestPosition: member.roles.highest.position,
        botHighestPosition: botHighestPos,
        targetRole: {
          id: targetRole.id,
          name: targetRole.name,
          position: targetRole.position,
          hasDangerousPerms:
            targetRole.permissions.has(PermissionsBitField.Flags.Administrator) ||
            targetRole.permissions.has(PermissionsBitField.Flags.ManageGuild),
        },
      });
      if (!safety.ok) {
        await ctx.reply(safety.message ?? 'Role safety check failed.');
        return true;
      }
      const roleName = targetRole.name;
      await targetRole.delete(`Deleted by ${ctx.authorTag}`);
      await ctx.reply(`Deleted role **${roleName}**.`);
      return true;
    }

    case 'role': {
      const sub = args[0]?.toLowerCase();
      const idxOffset = sub === 'add' || sub === 'remove' ? 1 : 0;
      const targetMember = await resolveGuildMember(guild, args[idxOffset]);
      const roleArg = args[idxOffset + 1];
      const roleId = parseSnowflake(roleArg);
      const roleObj = roleId
        ? guild.roles.cache.get(roleId)
        : guild.roles.cache.find(
            (r) =>
              r.name.toLowerCase() ===
              args
                .slice(idxOffset + 1)
                .join(' ')
                .toLowerCase()
          );
      if (!targetMember || !roleObj) {
        await ctx.reply('Usage: `role [add|remove] <user> <role>`');
        return true;
      }
      const safety = assertRoleSafety({
        actorIsAdmin,
        actorIsOwner,
        actorHighestPosition: member.roles.highest.position,
        botHighestPosition: botHighestPos,
        targetRole: {
          id: roleObj.id,
          name: roleObj.name,
          position: roleObj.position,
          hasDangerousPerms:
            roleObj.permissions.has(PermissionsBitField.Flags.Administrator) ||
            roleObj.permissions.has(PermissionsBitField.Flags.ManageGuild),
        },
      });
      if (!safety.ok) {
        await ctx.reply(safety.message ?? 'Role safety check blocked this change.');
        return true;
      }
      const shouldRemove = sub === 'remove' || (sub !== 'add' && targetMember.roles.cache.has(roleObj.id));
      if (shouldRemove) {
        await targetMember.roles.remove(roleObj, `By ${ctx.authorTag}`);
        await ctx.reply(`Removed <@&${roleObj.id}> from <@${targetMember.id}>.`);
      } else {
        await targetMember.roles.add(roleObj, `By ${ctx.authorTag}`);
        await ctx.reply(`Added <@&${roleObj.id}> to <@${targetMember.id}>.`);
      }
      return true;
    }

    case 'roles': {
      const q = args.join(' ').toLowerCase();
      const list = [...guild.roles.cache.values()]
        .filter((r) => r.id !== guild.id && (!q || r.name.toLowerCase().includes(q)))
        .sort((a, b) => b.position - a.position)
        .slice(0, 25)
        .map((r) => `<@&${r.id}> (${r.members.size})`);
      await ctx.reply({
        embed: buildNightEmbed(`Server Roles (${guild.roles.cache.size - 1})`, list.join('\n') || 'None matched.'),
      });
      return true;
    }

    case 'members': {
      const q = args.join(' ').trim().toLowerCase();
      const role = guild.roles.cache.find((r) => r.name.toLowerCase() === q || r.id === parseSnowflake(q));
      if (!role) {
        await ctx.reply('Specify a valid role name or mention to list members.');
        return true;
      }
      const mems = [...role.members.values()].slice(0, 30).map((m) => `<@${m.id}> (${m.user.username})`);
      await ctx.reply({
        embed: buildNightEmbed(`Members in ${role.name} (${role.members.size})`, mems.join('\n') || 'No members.'),
      });
      return true;
    }

    case 'editrole': {
      const sub = args[0]?.toLowerCase();
      const roleId = parseSnowflake(args[1]);
      const roleObj = roleId ? guild.roles.cache.get(roleId) : null;
      const val = args.slice(2).join(' ');
      if (!roleObj || !sub || !val) {
        await ctx.reply('Usage: `editrole <name|color|hoist|mentionable|position> <role> <value>`');
        return true;
      }
      if (sub === 'name') await roleObj.setName(val);
      else if (sub === 'color') await roleObj.setColor(val === 'clear' ? 0 : Number.parseInt(val.replace('#', ''), 16));
      else if (sub === 'hoist') await roleObj.setHoist(val === 'true' || val === 'on');
      else if (sub === 'mentionable') await roleObj.setMentionable(val === 'true' || val === 'on');
      else if (sub === 'position') await roleObj.setPosition(Number(val) || 1);
      await ctx.reply(`Updated role **${roleObj.name}** (${sub}).`);
      return true;
    }

    case 'editchannel': {
      const maybeId = parseSnowflake(args[0]);
      const chId = maybeId && guild.channels.cache.has(maybeId) ? maybeId : ctx.channelId;
      const prop = (maybeId && guild.channels.cache.has(maybeId) ? args[1] : args[0])?.toLowerCase();
      const val = args.slice(maybeId && guild.channels.cache.has(maybeId) ? 2 : 1).join(' ');
      const ch = await guild.channels.fetch(chId).catch(() => null);
      if (!ch || !prop || !val || !('edit' in ch)) {
        await ctx.reply('Usage: `editchannel [channel] <name|topic|slowmode|nsfw> <value>`');
        return true;
      }
      if (prop === 'name') await (ch as TextChannel).setName(val);
      else if (prop === 'topic') await (ch as TextChannel).setTopic(val);
      else if (prop === 'nsfw') await (ch as TextChannel).setNSFW(val === 'true' || val === 'on');
      else if (prop === 'slowmode') await (ch as TextChannel).setRateLimitPerUser(Number(val) || 0);
      await ctx.reply(`Updated <#${ch.id}> (${prop}).`);
      return true;
    }

    case 'say': {
      let useEmbed = false;
      let colorHex = '#3b82f6';
      let targetChId = ctx.channelId;
      const rest: string[] = [];
      for (let i = 0; i < args.length; i++) {
        const t = args[i];
        if (t === '-e') {
          useEmbed = true;
        } else if (t === '-c' && args[i + 1]) {
          colorHex = args[++i];
        } else if (rest.length === 0 && parseSnowflake(t) && guild.channels.cache.has(parseSnowflake(t)!)) {
          targetChId = parseSnowflake(t)!;
        } else {
          rest.push(t);
        }
      }
      const msg = rest.join(' ').trim();
      if (!msg) {
        await ctx.reply('Provide a message for NightBot to say.');
        return true;
      }
      const ch = await guild.channels.fetch(targetChId).catch(() => null);
      if (ch && ch.isTextBased() && !ch.isDMBased()) {
        await ch.send(
          useEmbed
            ? { embeds: [buildNightEmbed('', msg, colorHex).setTitle(null)] }
            : { content: msg, allowedMentions: { parse: ['users', 'roles'] } }
        );
      }
      return true;
    }

    case 'testfilter': {
      const filterKey = args[0] as AutomodFilterKey;
      const sample = args.slice(1).join(' ');
      if (!filterKey || !sample) {
        await ctx.reply('Usage: `testfilter <filterKey> <sampleText>`');
        return true;
      }
      const res = evaluateAutomodMessage(
        {
          guildId: guild.id,
          channelId: ctx.channelId,
          parentId: null,
          authorId: ctx.authorId,
          memberRoleIds: [],
          isBot: false,
          isModeratorOrAdmin: false,
          content: sample,
          attachmentCount: 0,
          imageAttachmentCount: 0,
          attachmentFilenames: [],
          stickerCount: 0,
          mentionCount: 0,
          mentionedUserIds: [],
          mentionedRoleIds: [],
          pollTexts: [],
          timestampMs: Date.now(),
        },
        { ...config.automod, enabled: true },
        testState
      );
      await ctx.reply(
        res
          ? `Matched filter **${res.filterKey}** (action: \`${res.action}\`): ${res.reason}`
          : 'No active Automod filter triggered on that sample.'
      );
      return true;
    }

    default:
      return false;
  }
}
