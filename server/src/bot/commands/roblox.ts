import { lookupRobloxUserByUsername, syncMemberRobloxRoles } from '../../services/robloxService.js';
import { applyRobloxLink, robloxResultText, type RobloxSyncResult } from '../../services/robloxSync.js';
import { confirmVerification, saveRobloxLink, startVerification } from '../../services/robloxVerification.js';
import { buildNightEmbed, isMemberAdmin, resolveGuildMember, type UnifiedCommandContext } from './helpers.js';
import { tr, type BotText } from '../../i18n/index.js';

const SYNC_STATUS: Record<RobloxSyncResult['status'], BotText> = {
  synced: 'up to date',
  unlinked: 'not linked',
  too_new: 'account too new',
  excluded: 'excluded',
};

const ROBLOX_COMMANDS = new Set(['getroles', 'update', 'verify']);

export async function executeRobloxCommand(ctx: UnifiedCommandContext): Promise<boolean> {
  const { commandName, args, guild, member, config } = ctx;
  if (!ROBLOX_COMMANDS.has(commandName)) return false;
  if (!config.enabledPlugins?.roblox) {
    await ctx.reply(tr(ctx.config, 'Roblox plugin is not enabled on this server.'));
    return true;
  }

  switch (commandName) {
    case 'getroles': {
      const res = await syncMemberRobloxRoles(guild, member, config.roblox);
      if (res.status === 'unlinked') {
        await ctx.reply(
          tr(ctx.config, 'Your Discord account is not verified yet. Run `verify <robloxUsername>` first.')
        );
        return true;
      }
      await ctx.reply({
        embed: buildNightEmbed(
          tr(ctx.config, 'Roblox Role Sync'),
          tr(
            ctx.config,
            '**Roblox Account:** {robloxUsername}\n**Status:** {status}\n**Added Roles:** {count}\n**Removed Roles:** {count2}',
            {
              robloxUsername: res.robloxUsername ?? '',
              status: tr(ctx.config, SYNC_STATUS[res.status]),
              count: res.addedRoles.length,
              count2: res.removedRoles.length,
            }
          )
        ),
      });
      return true;
    }

    case 'update': {
      const target = await resolveGuildMember(guild, args[0]);
      if (!target) {
        await ctx.reply(tr(ctx.config, 'Specify a member to update Roblox roles for.'));
        return true;
      }
      const res = await syncMemberRobloxRoles(guild, target, config.roblox);
      await ctx.reply(
        tr(ctx.config, 'Updated Roblox roles for <@{target}> ({status}).', {
          target: target.id,
          status: tr(ctx.config, SYNC_STATUS[res.status]),
        })
      );
      return true;
    }

    case 'verify': {
      if (args[0]?.toLowerCase() === 'bypass') {
        if (!isMemberAdmin(member)) {
          await ctx.reply({
            content: tr(ctx.config, 'Only server administrators can verify other members.'),
            ephemeral: true,
          });
          return true;
        }
        const target = await resolveGuildMember(guild, args[1]);
        const rbxName = args[2];
        if (!target || !rbxName) {
          await ctx.reply(tr(ctx.config, 'Usage: {usage}', { usage: '`verify bypass <user> <robloxUsername>`' }));
          return true;
        }
        const profile = await lookupRobloxUserByUsername(rbxName);
        if (!profile) {
          await ctx.reply(tr(ctx.config, 'Roblox user `{rbxName}` not found.', { rbxName }));
          return true;
        }
        await saveRobloxLink(target.id, profile);
        await applyRobloxLink(guild, target, config.roblox);
        await ctx.reply(
          tr(ctx.config, 'Bypass-verified <@{target}> as **{name}** (`{profile}`).', {
            target: target.id,
            name: profile.name,
            profile: profile.id,
          })
        );
        return true;
      }

      const rbxName = args[0];
      if (!rbxName) {
        const result = await confirmVerification(member.id);
        if (result.ok) {
          const synced = await applyRobloxLink(guild, member, config.roblox);
          await ctx.reply(robloxResultText(synced, config));
        } else if (result.error === 'CODE_NOT_FOUND') {
          await ctx.reply(
            tr(ctx.config, 'Verification code `{code}` was not found in your Roblox About bio yet.', {
              code: result.code,
            })
          );
        } else {
          await ctx.reply(
            tr(
              ctx.config,
              'Usage: `verify <robloxUsername>`, then run `verify` again once your code is in your Roblox bio.'
            )
          );
        }
        return true;
      }

      const started = await startVerification(member.id, rbxName);
      if (!started.ok) {
        await ctx.reply(
          started.error === 'NOT_FOUND'
            ? tr(ctx.config, 'Could not find Roblox account `{rbxName}`.', { rbxName })
            : tr(ctx.config, 'Too many people are verifying right now. Please try again in a few minutes.')
        );
        return true;
      }
      await ctx.reply({
        embed: buildNightEmbed(
          tr(ctx.config, 'Roblox Verification Started'),
          tr(
            ctx.config,
            'Place this exact code anywhere in your Roblox profile **About** section for **{name}**, then run `verify` again within 15 minutes:\n\n```\n{code}\n```',
            { name: started.profile.name, code: started.code }
          )
        ),
      });
      return true;
    }

    default:
      return false;
  }
}
