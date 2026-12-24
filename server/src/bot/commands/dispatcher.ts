import {
  MessageFlags,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type Message,
  type TextChannel,
} from 'discord.js';
import { BUILT_IN_COMMANDS, FUN_COMMANDS } from '@nightbot/shared';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { markOwnDeletion } from '../../services/ownDeletions.js';
import { checkCommandPermission } from '../../services/permissionService.js';
import { recordUsageLog } from '../../services/usageLogService.js';
import { logCommandUse } from '../plugins/logging.js';
import { handleCustomCommand } from '../plugins/customCommands.js';
import { executeAdminCommand } from './admin.js';
import { executeFunCommand } from './fun.js';
import {
  isMemberAdmin,
  isMemberMod,
  memberMeetsLevel,
  type CommandPermissionLevel,
  type CommandReplyPayload,
  type UnifiedCommandContext,
} from './helpers.js';
import { executeInfoCommand } from './info.js';
import { executeModerationCommand, extractModerationFlags, resolveTargetFromMessageOrArg } from './moderation.js';
import { executeRobloxCommand } from './roblox.js';
import { buildSlashArgs, slashOptionsFor, suggestDurations, type SlashValues } from './slashOptions.js';
import { executeUtilityCommand } from './utility.js';

export { extractModerationFlags, resolveTargetFromMessageOrArg };

const builtInByAlias = new Map<string, (typeof BUILT_IN_COMMANDS)[number]>();
for (const cmd of BUILT_IN_COMMANDS) {
  builtInByAlias.set(cmd.name, cmd);
  for (const alias of cmd.defaultAliases) builtInByAlias.set(alias, cmd);
}
const funNames = new Set(FUN_COMMANDS.map((f) => f.name));

/**
 * The level a member needs to run a built-in command. `say` always needs at least a moderator
 * because it lets the bot speak (and ping) on the member's behalf.
 */
export function requiredLevelFor(
  commandName: string,
  defaultPermission: CommandPermissionLevel | undefined
): CommandPermissionLevel {
  const level = defaultPermission ?? 'everyone';
  if (commandName === 'say' && level === 'everyone') return 'moderator';
  return level;
}

export async function executeBuiltInCommand(ctx: UnifiedCommandContext): Promise<boolean> {
  const { commandName, guild, member, config } = ctx;
  const meta = builtInByAlias.get(commandName);
  const canonicalName = meta ? meta.name : funNames.has(commandName) ? commandName : null;
  if (!canonicalName) return false;

  ctx.commandName = canonicalName;
  const override = config.commands?.[canonicalName];
  const isAdmin = isMemberAdmin(member);
  const isMod = isMemberMod(member, config);
  const parentId =
    ctx.sourceMessage && 'parentId' in ctx.sourceMessage.channel ? ctx.sourceMessage.channel.parentId : null;

  const permCheck = checkCommandPermission({
    isBuiltIn: true,
    commandName: canonicalName,
    commandEnabled: override ? override.enabled : true,
    canDisable: meta?.canDisable ?? true,
    isGuildAdminOrManager: isAdmin,
    isServerMod: isMod,
    memberRoleIds: [...member.roles.cache.keys()],
    channelId: ctx.channelId,
    parentChannelId: parentId,
    coreSettings: config.core,
    commandPerms: {
      requiredRoles: override?.requiredRoles ?? [],
      ignoredRoles: override?.ignoredRoles ?? [],
      requiredChannels: override?.requiredChannels ?? [],
      ignoredChannels: override?.ignoredChannels ?? [],
    },
  });

  if (!permCheck.allowed) {
    if (override?.noPermissionMessage) {
      await ctx.reply({ content: override.noPermissionMessage, ephemeral: true });
    } else if (ctx.interaction || ctx.alwaysRespond) {
      await ctx.reply({ content: 'You cannot use this command here.', ephemeral: true });
    }
    return true;
  }

  // Enforce the command's required level (moderation commands need a moderator, admin commands an admin).
  const requiredLevel = requiredLevelFor(canonicalName, meta?.defaultPermission);
  if (!memberMeetsLevel(member, config, requiredLevel)) {
    await ctx.reply({
      content:
        override?.noPermissionMessage ||
        (requiredLevel === 'admin'
          ? 'This command requires Administrator or Manage Server permission.'
          : 'This command is for server moderators only.'),
      ephemeral: true,
    });
    return true;
  }

  // Record command log
  void recordUsageLog({
    guildId: guild.id,
    kind: 'command',
    actorId: ctx.authorId,
    actorTag: ctx.authorTag,
    summary: `/${canonicalName} ${ctx.rawArgs}${ctx.explicitDuration ? ` (${ctx.explicitDuration})` : ''}`
      .trim()
      .slice(0, 120),
    dangerous: meta?.category === 'moderation' || meta?.category === 'admin',
  });

  void logCommandUse({
    guild,
    cfg: config,
    member,
    userId: ctx.authorId,
    channelId: ctx.channelId,
    text: `/${canonicalName} ${ctx.rawArgs}`,
  });

  if (await executeInfoCommand(ctx)) return true;
  if (await executeModerationCommand(ctx)) return true;
  if (await executeAdminCommand(ctx)) return true;
  if (await executeRobloxCommand(ctx)) return true;
  if (await executeUtilityCommand(ctx)) return true;
  if (await executeFunCommand(ctx)) return true;
  return false;
}

export async function handlePrefixMessage(message: Message): Promise<boolean> {
  if (!message.guild || message.author.bot || !message.member) return false;
  const cfg = await getGuildConfig(message.guild.id);
  if (!cfg.core.enablePrefixCommands) return false;

  const prefix = cfg.core.prefix || 'n!';
  if (!message.content.startsWith(prefix)) return false;

  const body = message.content.slice(prefix.length).trim();
  if (!body) return false;

  const spaceIdx = body.search(/\s/);
  const invName = (spaceIdx === -1 ? body : body.slice(0, spaceIdx)).toLowerCase();
  const rawArgs = spaceIdx === -1 ? '' : body.slice(spaceIdx + 1).trim();

  // Check per-guild custom command aliases on built-in commands too
  let matchedBuiltInName: string | null = builtInByAlias.has(invName) || funNames.has(invName) ? invName : null;
  if (!matchedBuiltInName) {
    for (const [cmdName, ov] of Object.entries(cfg.commands ?? {})) {
      if (ov.aliases?.some((a) => a.toLowerCase() === invName)) {
        matchedBuiltInName = cmdName;
        break;
      }
    }
  }

  const sendReply = async (payload: CommandReplyPayload | string) => {
    const normalized: CommandReplyPayload = typeof payload === 'string' ? { content: payload } : payload;
    if (normalized.silent) {
      if (message.deletable && cfg.moderation.deleteModInvocation) {
        markOwnDeletion(message.id);
        await message.delete().catch(() => null);
      }
      return;
    }
    const opts = normalized.embed
      ? { embeds: [normalized.embed], allowedMentions: { parse: [] as Array<'users' | 'roles' | 'everyone'> } }
      : { content: normalized.content ?? '', allowedMentions: { parse: [] as Array<'users' | 'roles' | 'everyone'> } };

    if (cfg.core.useDiscordReply) {
      await message.reply(opts).catch(() => null);
    } else {
      await (message.channel as TextChannel).send(opts).catch(() => null);
    }
  };

  if (matchedBuiltInName) {
    const ctx: UnifiedCommandContext = {
      guild: message.guild,
      member: message.member,
      channelId: message.channel.id,
      authorId: message.author.id,
      authorTag: message.author.username,
      commandName: matchedBuiltInName,
      rawArgs,
      args: rawArgs.split(/\s+/).filter(Boolean),
      config: cfg,
      repliedMessageAuthorId: message.reference?.messageId
        ? ((await message.fetchReference().catch(() => null))?.author.id ?? null)
        : null,
      reply: sendReply,
      sourceMessage: message,
    };
    return executeBuiltInCommand(ctx);
  }

  return handleCustomCommand(message, invName, rawArgs, cfg, async (nestedCmdText) => {
    const parts = nestedCmdText.trim().split(/\s+/);
    const nName = (parts[0] ?? '').toLowerCase();
    const nArgs = parts.slice(1).join(' ');
    if (builtInByAlias.has(nName)) {
      await executeBuiltInCommand({
        guild: message.guild!,
        member: message.member!,
        channelId: message.channel.id,
        authorId: message.author.id,
        authorTag: message.author.username,
        commandName: nName,
        rawArgs: nArgs,
        args: nArgs.split(/\s+/).filter(Boolean),
        config: cfg,
        repliedMessageAuthorId: null,
        reply: sendReply,
        sourceMessage: message,
      });
    }
  });
}

export async function handleChatInputCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild || !interaction.member) return;
  const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
  if (!member) return;

  const cfg = await getGuildConfig(interaction.guild.id);
  const commandName = interaction.commandName.toLowerCase();
  const subcommand = interaction.options.getSubcommand(false);
  const values: SlashValues = {};
  for (const option of slashOptionsFor(commandName, subcommand)) {
    values[option.name] = interaction.options.get(option.name)?.value;
  }
  const built = buildSlashArgs(commandName, subcommand, values, interaction.channelId);
  if (typeof built === 'string') {
    await interaction.reply({ content: built, flags: MessageFlags.Ephemeral }).catch(() => null);
    return;
  }

  await interaction.deferReply().catch(() => null);

  let responded = false;
  const ctx: UnifiedCommandContext = {
    guild: interaction.guild,
    member,
    channelId: interaction.channelId,
    authorId: interaction.user.id,
    authorTag: interaction.user.username,
    commandName,
    rawArgs: built.args.join(' '),
    args: built.args,
    explicitDuration: built.duration ?? null,
    config: cfg,
    repliedMessageAuthorId: null,
    interaction,
    reply: async (payload) => {
      const p: CommandReplyPayload = typeof payload === 'string' ? { content: payload } : payload;
      const body = p.embed
        ? { embeds: [p.embed], allowedMentions: { parse: [] as Array<'users' | 'roles' | 'everyone'> } }
        : { content: p.content || 'Done.', allowedMentions: { parse: [] as Array<'users' | 'roles' | 'everyone'> } };
      const isPrivate = p.ephemeral || p.silent;
      if (isPrivate && !responded && (interaction.deferred || interaction.replied)) {
        // The defer was public; drop it and answer privately so ephemeral text is not shown to everyone.
        await interaction.deleteReply().catch(() => null);
        await interaction.followUp({ ...body, flags: MessageFlags.Ephemeral }).catch(() => null);
      } else if (isPrivate && responded) {
        await interaction.followUp({ ...body, flags: MessageFlags.Ephemeral }).catch(() => null);
      } else if (interaction.deferred || interaction.replied) {
        if (responded) await interaction.followUp(body).catch(() => null);
        else await interaction.editReply(body).catch(() => null);
      } else {
        await interaction.reply({ ...body, flags: isPrivate ? MessageFlags.Ephemeral : undefined }).catch(() => null);
      }
      responded = true;
    },
  };

  const handled = await executeBuiltInCommand(ctx);
  if (!responded) {
    // Never leave "NightBot is thinking…" hanging.
    await interaction.editReply({ content: handled ? 'Done.' : 'This command is not available.' }).catch(() => null);
  }
}

export async function handleSlashAutocomplete(interaction: AutocompleteInteraction): Promise<void> {
  const focused = interaction.options.getFocused(true);
  const option = slashOptionsFor(interaction.commandName, interaction.options.getSubcommand(false)).find(
    (o) => o.name === focused.name
  );
  const suggestions = option?.duration
    ? suggestDurations(focused.value, option.duration, interaction.commandName === 'slowmode')
    : [];
  await interaction.respond(suggestions).catch(() => null);
}
