import { lookupRobloxUserByUsername, syncMemberRobloxRoles } from '../../services/robloxService.js';
import { applyRobloxLink, robloxResultText } from '../../services/robloxSync.js';
import { confirmVerification, saveRobloxLink, startVerification } from '../../services/robloxVerification.js';
import { buildNightEmbed, isMemberAdmin, resolveGuildMember, type UnifiedCommandContext } from './helpers.js';

const ROBLOX_COMMANDS = new Set(['getroles', 'update', 'verify']);

export async function executeRobloxCommand(ctx: UnifiedCommandContext): Promise<boolean> {
  const { commandName, args, guild, member, config } = ctx;
  if (!ROBLOX_COMMANDS.has(commandName)) return false;
  if (!config.enabledPlugins?.roblox) {
    await ctx.reply('Roblox plugin is not enabled on this server.');
    return true;
  }

  switch (commandName) {
    case 'getroles': {
      const res = await syncMemberRobloxRoles(guild, member, config.roblox);
      if (res.status === 'unlinked') {
        await ctx.reply('Your Discord account is not verified yet. Run `verify <robloxUsername>` first.');
        return true;
      }
      await ctx.reply({
        embed: buildNightEmbed(
          'Roblox Role Sync',
          `**Roblox Account:** ${res.robloxUsername}\n**Status:** ${res.status}\n**Added Roles:** ${res.addedRoles.length}\n**Removed Roles:** ${res.removedRoles.length}`
        ),
      });
      return true;
    }

    case 'update': {
      const target = await resolveGuildMember(guild, args[0]);
      if (!target) {
        await ctx.reply('Specify a member to update Roblox roles for.');
        return true;
      }
      const res = await syncMemberRobloxRoles(guild, target, config.roblox);
      await ctx.reply(`Updated Roblox roles for <@${target.id}> (${res.status}).`);
      return true;
    }

    case 'verify': {
      if (args[0]?.toLowerCase() === 'bypass') {
        if (!isMemberAdmin(member)) {
          await ctx.reply({ content: 'Only server administrators can verify other members.', ephemeral: true });
          return true;
        }
        const target = await resolveGuildMember(guild, args[1]);
        const rbxName = args[2];
        if (!target || !rbxName) {
          await ctx.reply('Usage: `verify bypass <user> <robloxUsername>`');
          return true;
        }
        const profile = await lookupRobloxUserByUsername(rbxName);
        if (!profile) {
          await ctx.reply(`Roblox user \`${rbxName}\` not found.`);
          return true;
        }
        await saveRobloxLink(target.id, profile);
        await applyRobloxLink(guild, target, config.roblox);
        await ctx.reply(`Bypass-verified <@${target.id}> as **${profile.name}** (\`${profile.id}\`).`);
        return true;
      }

      const rbxName = args[0];
      if (!rbxName) {
        const result = await confirmVerification(member.id);
        if (result.ok) {
          const synced = await applyRobloxLink(guild, member, config.roblox);
          await ctx.reply(robloxResultText(synced, config.roblox));
        } else if (result.error === 'CODE_NOT_FOUND') {
          await ctx.reply(`Verification code \`${result.code}\` was not found in your Roblox About bio yet.`);
        } else {
          await ctx.reply(
            'Usage: `verify <robloxUsername>`, then run `verify` again once your code is in your Roblox bio.'
          );
        }
        return true;
      }

      const started = await startVerification(member.id, rbxName);
      if (!started.ok) {
        await ctx.reply(
          started.error === 'NOT_FOUND'
            ? `Could not find Roblox account \`${rbxName}\`.`
            : 'Too many people are verifying right now. Please try again in a few minutes.'
        );
        return true;
      }
      await ctx.reply({
        embed: buildNightEmbed(
          'Roblox Verification Started',
          `Place this exact code anywhere in your Roblox profile **About** section for **${started.profile.name}**, then run \`verify\` again within 15 minutes:\n\n\`\`\`\n${started.code}\n\`\`\``
        ),
      });
      return true;
    }

    default:
      return false;
  }
}
