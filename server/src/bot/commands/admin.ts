import { PermissionsBitField, type TextChannel } from 'discord.js';
import { PLUGINS_REGISTRY, type AutomodFilterKey } from '@nightbot/shared';
import { evaluateAutomodMessage, type AutomodRuntimeState } from '../plugins/automodEngine.js';
import { updateGuildConfig } from '../../services/guildConfigCache.js';
import { assertRoleSafety } from '../../services/permissionService.js';
import { securityHealth } from '../../services/securityHealth.js';
import { countDestructiveAction } from '../plugins/antiNuke.js';
import {
  buildNightEmbed,
  dashboardUrlForGuild,
  isMemberAdmin,
  parseSnowflake,
  resolveGuildMember,
  type UnifiedCommandContext,
} from './helpers.js';
import { tr, trListed, trText } from '../../i18n/index.js';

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
        await ctx.reply(tr(config, 'Current server prefix is `{prefix}`', { prefix: config.core.prefix }));
        return true;
      }
      if (!actorIsAdmin) {
        await ctx.reply(tr(config, 'Only server administrators can change the prefix.'));
        return true;
      }
      if (next.length > 5) {
        await ctx.reply(tr(config, 'Prefix must be 5 characters or fewer.'));
        return true;
      }
      await updateGuildConfig(guild.id, { $set: { 'core.prefix': next } });
      await ctx.reply(tr(config, 'Updated NightBot prefix to `{next}`.', { next }));
      return true;
    }

    case 'dashboard': {
      const q = args.join(' ').trim().toLowerCase();
      if (!q) {
        await ctx.reply(tr(config, 'Open NightBot Dashboard: {value}', { value: dashboardUrlForGuild(guild.id) }));
        return true;
      }
      const match = PLUGINS_REGISTRY.find((p) => p.slug.includes(q) || p.defaultName.toLowerCase().includes(q));
      await ctx.reply(
        match
          ? tr(config, '**{defaultName} Settings:** {value}', {
              defaultName: trListed(config, match.defaultName),
              value: dashboardUrlForGuild(guild.id, `/${match.slug}`),
            })
          : tr(config, 'NightBot Dashboard: {value}', { value: dashboardUrlForGuild(guild.id) })
      );
      return true;
    }

    case 'diagnose': {
      const me = guild.members.me;
      const health = securityHealth(guild);
      const missing = health.missingPermissions.map((name) => tr(config, name));
      if (!me?.permissions.has(PermissionsBitField.Flags.ManageMessages)) missing.push(tr(config, 'Manage Messages'));
      const enabledCount = Object.values(config.enabledPlugins ?? {}).filter(Boolean).length;
      await ctx.reply({
        embed: buildNightEmbed(
          tr(config, 'NightBot Diagnostics'),
          `${tr(
            config,
            '**Bot Highest Role Position:** {botHighestPos}\n**Enabled Plugins:** {enabledCount}/{count}\n**Missing Core Permissions:** {value}',
            {
              botHighestPos,
              enabledCount,
              count: PLUGINS_REGISTRY.length,
              value: missing.length > 0 ? missing.join(', ') : tr(config, 'None (Healthy)'),
            }
          )}${
            health.rolesOutOfReach.length > 0
              ? `\n${tr(
                  config,
                  '⚠️ **NightBot cannot stop people with these roles**, because they are not below its own: {roles}. Move the NightBot role to the top of the role list.',
                  { roles: health.rolesOutOfReach.slice(0, 20).join(', ') }
                )}`
              : ''
          }`
        ),
      });
      return true;
    }

    case 'listmods': {
      const roles = config.moderation.moderatorRoles
        .map((id) => (guild.roles.cache.has(id) ? `<@&${id}>` : `\`${id}\``))
        .join(', ');
      await ctx.reply({
        embed: buildNightEmbed(
          tr(config, 'Configured Moderator Roles'),
          roles || tr(config, 'No explicit moderator roles configured yet.')
        ),
      });
      return true;
    }

    case 'nick': {
      const target = await resolveGuildMember(guild, args[0]);
      if (!target) {
        await ctx.reply(tr(config, 'Specify a member (or NightBot) to rename.'));
        return true;
      }
      const nextNick = args.slice(1).join(' ').trim() || null;
      if (!target.manageable) {
        await ctx.reply(tr(config, 'NightBot cannot change that member’s nickname due to role hierarchy.'));
        return true;
      }
      await target.setNickname(nextNick, tr(config, 'Changed by {user}', { user: ctx.authorTag }));
      await ctx.reply(
        nextNick
          ? tr(config, 'Changed <@{target}> nickname to **{nextNick}**.', { target: target.id, nextNick })
          : tr(config, 'Cleared <@{target}> nickname.', { target: target.id })
      );
      return true;
    }

    case 'addrole': {
      const name = args[0];
      if (!name) {
        await ctx.reply(tr(config, 'Usage: {usage}', { usage: '`addrole <name> [#hexColor]`' }));
        return true;
      }
      const color = /^#?[0-9a-f]{6}$/i.test(args[1] ?? '') ? (`#${args[1].replace('#', '')}` as const) : undefined;
      const created = await guild.roles.create({
        name: name.slice(0, 100),
        color: color ? Number.parseInt(color.slice(1), 16) : undefined,
        reason: tr(config, 'Created by {user}', { user: ctx.authorTag }),
      });
      await ctx.reply(tr(config, 'Created role <@&{created}> ({name}).', { created: created.id, name: created.name }));
      return true;
    }

    case 'delrole': {
      const roleId = parseSnowflake(args[0]);
      const targetRole = roleId
        ? guild.roles.cache.get(roleId)
        : guild.roles.cache.find((r) => r.name.toLowerCase() === args.join(' ').toLowerCase());
      if (!targetRole) {
        await ctx.reply(tr(config, 'Role not found.'));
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
        await ctx.reply(trText(config, safety.message ?? { text: 'Role safety check failed.' }));
        return true;
      }
      const roleName = targetRole.name;
      await targetRole.delete(tr(config, 'Deleted by {user}', { user: ctx.authorTag }));
      void countDestructiveAction(guild, member.id, 'role');
      await ctx.reply(tr(config, 'Deleted role **{roleName}**.', { roleName }));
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
        await ctx.reply(tr(config, 'Usage: {usage}', { usage: '`role [add|remove] <user> <role>`' }));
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
        await ctx.reply(trText(config, safety.message ?? { text: 'Role safety check failed.' }));
        return true;
      }
      const shouldRemove = sub === 'remove' || (sub !== 'add' && targetMember.roles.cache.has(roleObj.id));
      if (shouldRemove) {
        await targetMember.roles.remove(roleObj, tr(config, 'Changed by {user}', { user: ctx.authorTag }));
        await ctx.reply(
          tr(config, 'Removed <@&{roleObj}> from <@{targetMember}>.', {
            roleObj: roleObj.id,
            targetMember: targetMember.id,
          })
        );
      } else {
        await targetMember.roles.add(roleObj, tr(config, 'Changed by {user}', { user: ctx.authorTag }));
        await ctx.reply(
          tr(config, 'Added <@&{roleObj}> to <@{targetMember}>.', {
            roleObj: roleObj.id,
            targetMember: targetMember.id,
          })
        );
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
        embed: buildNightEmbed(
          tr(config, 'Server Roles ({count})', { count: guild.roles.cache.size - 1 }),
          list.join('\n') || tr(config, 'None matched.')
        ),
      });
      return true;
    }

    case 'members': {
      const q = args.join(' ').trim().toLowerCase();
      const role = guild.roles.cache.find((r) => r.name.toLowerCase() === q || r.id === parseSnowflake(q));
      if (!role) {
        await ctx.reply(tr(config, 'Specify a valid role name or mention to list members.'));
        return true;
      }
      const mems = [...role.members.values()].slice(0, 30).map((m) => `<@${m.id}> (${m.user.username})`);
      await ctx.reply({
        embed: buildNightEmbed(
          tr(config, 'Members in {name} ({count})', { name: role.name, count: role.members.size }),
          mems.join('\n') || tr(config, 'No members.')
        ),
      });
      return true;
    }

    case 'editrole': {
      const sub = args[0]?.toLowerCase();
      const roleId = parseSnowflake(args[1]);
      const roleObj = roleId ? guild.roles.cache.get(roleId) : null;
      const val = args.slice(2).join(' ');
      if (!roleObj || !sub || !val) {
        await ctx.reply(
          tr(config, 'Usage: {usage}', {
            usage: '`editrole <name|color|hoist|mentionable|position> <role> <value>`',
          })
        );
        return true;
      }
      if (sub === 'name') await roleObj.setName(val);
      else if (sub === 'color') await roleObj.setColor(val === 'clear' ? 0 : Number.parseInt(val.replace('#', ''), 16));
      else if (sub === 'hoist') await roleObj.setHoist(val === 'true' || val === 'on');
      else if (sub === 'mentionable') await roleObj.setMentionable(val === 'true' || val === 'on');
      else if (sub === 'position') await roleObj.setPosition(Number(val) || 1);
      await ctx.reply(tr(config, 'Updated role **{name}** ({sub}).', { name: roleObj.name, sub }));
      return true;
    }

    case 'editchannel': {
      const maybeId = parseSnowflake(args[0]);
      const chId = maybeId && guild.channels.cache.has(maybeId) ? maybeId : ctx.channelId;
      const prop = (maybeId && guild.channels.cache.has(maybeId) ? args[1] : args[0])?.toLowerCase();
      const val = args.slice(maybeId && guild.channels.cache.has(maybeId) ? 2 : 1).join(' ');
      const ch = await guild.channels.fetch(chId).catch(() => null);
      if (!ch || !prop || !val || !('edit' in ch)) {
        await ctx.reply(
          tr(config, 'Usage: {usage}', { usage: '`editchannel [channel] <name|topic|slowmode|nsfw> <value>`' })
        );
        return true;
      }
      if (prop === 'name') await (ch as TextChannel).setName(val);
      else if (prop === 'topic') await (ch as TextChannel).setTopic(val);
      else if (prop === 'nsfw') await (ch as TextChannel).setNSFW(val === 'true' || val === 'on');
      else if (prop === 'slowmode') await (ch as TextChannel).setRateLimitPerUser(Number(val) || 0);
      await ctx.reply(tr(config, 'Updated <#{ch}> ({prop}).', { ch: ch.id, prop }));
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
        await ctx.reply(tr(config, 'Provide a message for NightBot to say.'));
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
        await ctx.reply(tr(config, 'Usage: {usage}', { usage: '`testfilter <filterKey> <sampleText>`' }));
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
          ? tr(config, 'Matched filter **{filterKey}** (action: `{action}`): {reason}', {
              filterKey: res.filterKey,
              action: res.action,
              reason: trText(config, res.reason),
            })
          : tr(config, 'No active Automod filter triggered on that sample.')
      );
      return true;
    }

    default:
      return false;
  }
}
