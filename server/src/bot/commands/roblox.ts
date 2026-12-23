import { RobloxLinkModel } from '../../db/models/Community.js';
import {
  bioContainsVerificationCode,
  generateVerificationCode,
  lookupRobloxUserByUsername,
  syncMemberRobloxRoles,
} from '../../services/robloxService.js';
import { buildNightEmbed, isMemberAdmin, resolveGuildMember, type UnifiedCommandContext } from './helpers.js';

const ROBLOX_COMMANDS = new Set(['getroles', 'update', 'verify']);

const pendingVerifications = new Map<
  string,
  { robloxUserId: number; robloxUsername: string; createdAtMs: number | null; code: string }
>();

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
        await RobloxLinkModel.findOneAndUpdate(
          { discordUserId: target.id },
          {
            discordUserId: target.id,
            robloxUserId: profile.id,
            robloxUsername: profile.name,
            robloxCreatedAtMs: Date.parse(profile.created) || null,
            verifiedAt: new Date(),
          },
          { upsert: true }
        );
        await syncMemberRobloxRoles(guild, target, config.roblox);
        await ctx.reply(`Bypass-verified <@${target.id}> as **${profile.name}** (\`${profile.id}\`).`);
        return true;
      }

      const existingPending = pendingVerifications.get(member.id);
      const rbxName = args[0];
      if (!rbxName && existingPending) {
        const profile = await lookupRobloxUserByUsername(existingPending.robloxUsername);
        if (profile && bioContainsVerificationCode(profile.description, existingPending.code)) {
          pendingVerifications.delete(member.id);
          await RobloxLinkModel.findOneAndUpdate(
            { discordUserId: member.id },
            {
              discordUserId: member.id,
              robloxUserId: profile.id,
              robloxUsername: profile.name,
              robloxCreatedAtMs: existingPending.createdAtMs,
              verifiedAt: new Date(),
            },
            { upsert: true }
          );
          await syncMemberRobloxRoles(guild, member, config.roblox);
          await ctx.reply(`Successfully verified as **${profile.name}**! Your roles have been synced.`);
          return true;
        }
        await ctx.reply(`Verification code \`${existingPending.code}\` was not found in your Roblox About bio yet.`);
        return true;
      }

      if (!rbxName) {
        await ctx.reply(
          'Usage: `verify <robloxUsername>` — then run `verify` again once your code is in your Roblox bio.'
        );
        return true;
      }

      const profile = await lookupRobloxUserByUsername(rbxName);
      if (!profile) {
        await ctx.reply(`Could not find Roblox account \`${rbxName}\`.`);
        return true;
      }

      const code = generateVerificationCode();
      pendingVerifications.set(member.id, {
        robloxUserId: profile.id,
        robloxUsername: profile.name,
        createdAtMs: Date.parse(profile.created) || null,
        code,
      });

      await ctx.reply({
        embed: buildNightEmbed(
          'Roblox Verification Started',
          `Place this exact code anywhere in your Roblox profile **About** section for **${profile.name}**, then run \`verify\` again:\n\n\`\`\`\n${code}\n\`\`\``
        ),
      });
      return true;
    }

    default:
      return false;
  }
}
