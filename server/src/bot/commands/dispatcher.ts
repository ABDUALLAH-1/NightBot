import {
  MessageFlags,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type InteractionEditReplyOptions,
  type InteractionReplyOptions,
  type MessageCreateOptions,
  type Message,
  type ModalBuilder,
  type TextChannel,
} from 'discord.js';
import { BUILT_IN_COMMANDS, findArabicCommand, FUN_COMMANDS } from '@nightbot/shared';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { markOwnDeletion } from '../../services/ownDeletions.js';
import { checkCommandPermission } from '../../services/permissionService.js';
import { recordUsageLog } from '../../services/usageLogService.js';
import { logCommandUse } from '../plugins/logging.js';
import { buildSuggestionForm } from '../plugins/suggestions.js';
import { handleCustomCommand } from '../plugins/customCommands.js';
import { executeAdminCommand } from './admin.js';
import { executeEventCommand } from './events.js';
import { executeFunCommand } from './fun.js';
import {
  isMemberAdmin,
  isMemberMod,
  memberMeetsLevel,
  toReplyBody,
  type CommandPermissionLevel,
  type CommandReplyPayload,
  type UnifiedCommandContext,
} from './helpers.js';
import { executeInfoCommand } from './info.js';
import { executeEconomyCommand } from './economy.js';
import { executeLevelCommand } from './levels.js';
import { executeModerationCommand, extractModerationFlags, resolveTargetFromMessageOrArg } from './moderation.js';
import { executeNightNewsCommand } from './nightNews.js';
import { executeRobloxCommand } from './roblox.js';
import { executeSecurityCommand } from './security.js';
import { buildSlashArgs, slashOptionsFor, suggestDurations, suggestFrom, type SlashValues } from './slashOptions.js';
import { executeTicketCommand } from './tickets.js';
import { executeUtilityCommand } from './utility.js';
import { tr } from '../../i18n/index.js';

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
      await ctx.reply({ content: tr(ctx.config, 'You cannot use this command here.'), ephemeral: true });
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
          ? tr(ctx.config, 'This command requires Administrator or Manage Server permission.')
          : tr(ctx.config, 'This command is for server moderators only.')),
      ephemeral: true,
    });
    return true;
  }

  // Record command log
  void recordUsageLog({
    guildId: guild.id,
    kind: 'command',
    actorId: ctx.anonymous ? 'anonymous' : ctx.authorId,
    actorTag: ctx.anonymous ? 'Anonymous' : ctx.authorTag,
    summary:
      `/${canonicalName} ${ctx.anonymous ? '' : ctx.rawArgs}${ctx.explicitDuration ? ` (${ctx.explicitDuration})` : ''}`
        .trim()
        .slice(0, 120),
    dangerous: meta?.category === 'moderation' || meta?.category === 'admin',
  });

  if (!ctx.anonymous) {
    void logCommandUse({
      guild,
      cfg: config,
      member,
      userId: ctx.authorId,
      channelId: ctx.channelId,
      text: `/${canonicalName} ${ctx.rawArgs}`,
    });
  }

  if (await executeInfoCommand(ctx)) return true;
  if (await executeModerationCommand(ctx)) return true;
  if (await executeSecurityCommand(ctx)) return true;
  if (await executeAdminCommand(ctx)) return true;
  if (await executeRobloxCommand(ctx)) return true;
  if (await executeTicketCommand(ctx)) return true;
  if (await executeLevelCommand(ctx)) return true;
  if (await executeEconomyCommand(ctx)) return true;
  if (await executeEventCommand(ctx)) return true;
  if (await executeNightNewsCommand(ctx)) return true;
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
    const opts = toReplyBody(normalized, cfg);

    if (cfg.core.useDiscordReply) {
      await message.reply(opts).catch(() => null);
    } else {
      await (message.channel as TextChannel).send(opts).catch(() => null);
    }
  };

  const { guild, member } = message;
  const runBuiltIn = async (commandName: string) => {
    const ctx: UnifiedCommandContext = {
      guild,
      member,
      channelId: message.channel.id,
      authorId: message.author.id,
      authorTag: message.author.username,
      commandName,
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
  };
  if (matchedBuiltInName) return runBuiltIn(matchedBuiltInName);

  const ranCustom = await handleCustomCommand(message, invName, rawArgs, cfg, nestedRunner(message, cfg, sendReply));
  if (ranCustom) return true;
  // Last, so a server's own command with the same name keeps working.
  const arabicName = findArabicCommand(invName);
  return arabicName ? runBuiltIn(arabicName) : false;
}

/** Runs the built-in commands that a custom command asks for with {c!...}. */
function nestedRunner(message: Message, cfg: GuildConfigDoc, reply: UnifiedCommandContext['reply']) {
  return async (nestedCmdText: string) => {
    const parts = nestedCmdText.trim().split(/\s+/);
    const typedName = (parts[0] ?? '').toLowerCase();
    const name = builtInByAlias.has(typedName) ? typedName : findArabicCommand(typedName);
    if (!name) return;
    const rawArgs = parts.slice(1).join(' ');
    await executeBuiltInCommand({
      guild: message.guild!,
      member: message.member!,
      channelId: message.channel.id,
      authorId: message.author.id,
      authorTag: message.author.username,
      commandName: name,
      rawArgs,
      args: parts.slice(1),
      config: cfg,
      repliedMessageAuthorId: null,
      reply,
      sourceMessage: message,
    });
  };
}

async function handleSlashCustomCommand(interaction: ChatInputCommandInteraction, cfg: GuildConfigDoc) {
  const { guild, channel, user, commandName } = interaction;
  if (!guild || !channel) return;
  const member = await guild.members.fetch(user.id).catch(() => null);
  if (!member) return;
  await interaction.deferReply().catch(() => null);
  let answered = false;
  const answer = async (body: MessageCreateOptions, hidden = false): Promise<Message | null> => {
    const first = !answered;
    answered = true;
    if (hidden) {
      if (first) await interaction.deleteReply().catch(() => null);
      return interaction
        .followUp({ ...body, flags: MessageFlags.Ephemeral } as InteractionReplyOptions)
        .catch(() => null);
    }
    return first
      ? interaction.editReply(body as InteractionEditReplyOptions).catch(() => null)
      : interaction.followUp(body as InteractionReplyOptions).catch(() => null);
  };
  const text = String(interaction.options.get('text')?.value ?? '');
  // The parts of a message that custom commands use.
  const message = {
    id: interaction.id,
    guild,
    channel,
    author: user,
    member,
    content: `/${commandName} ${text}`.trim(),
    deletable: false,
    reference: null,
    react: async () => null,
    delete: async () => null,
    reply: (body: MessageCreateOptions) => answer(body, true),
  } as unknown as Message;
  const reply = async (payload: CommandReplyPayload | string) => {
    const p: CommandReplyPayload = typeof payload === 'string' ? { content: payload } : payload;
    await answer(toReplyBody(p, cfg) as MessageCreateOptions, Boolean(p.ephemeral || p.silent));
  };
  const ran = await handleCustomCommand(message, commandName, text, cfg, nestedRunner(message, cfg, reply), (body) =>
    answer(body)
  );
  if (!answered) {
    await answer({ content: tr(cfg, ran ? 'Done.' : 'This command is not available.') }, true);
  }
}

/** The pop-up to show instead of running a slash command right away, or null. */
function commandForm(commandName: string, args: string[], cfg: GuildConfigDoc): ModalBuilder | null {
  if (commandName === 'suggest' && cfg.enabledPlugins?.suggestions) {
    const { submissionStyle, modalFields } = cfg.suggestions;
    if (submissionStyle === 'modal' && modalFields.length > 0)
      return buildSuggestionForm(cfg.suggestions, args.join(' '));
  }
  return null;
}

export async function handleChatInputCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild || !interaction.member) return;
  const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
  if (!member) return;

  const cfg = await getGuildConfig(interaction.guild.id);
  const commandName = interaction.commandName.toLowerCase();
  if (!builtInByAlias.has(commandName) && !funNames.has(commandName)) {
    return handleSlashCustomCommand(interaction, cfg);
  }
  const subcommand = interaction.options.getSubcommand(false);
  const values: SlashValues = {};
  for (const option of slashOptionsFor(commandName, subcommand)) {
    values[option.name] = interaction.options.get(option.name)?.value;
  }
  const built = buildSlashArgs(commandName, subcommand, values, interaction.channelId, cfg);
  if (typeof built === 'string') {
    await interaction.reply({ content: built, flags: MessageFlags.Ephemeral }).catch(() => null);
    return;
  }

  const form = commandForm(commandName, built.args, cfg);
  if (form) {
    // A form can only be opened instead of "NightBot is thinking…". Submitting it runs all permission checks.
    await interaction.showModal(form);
    return;
  }

  // Reports must not show the channel who ran the command.
  const isPrivateCommand = commandName === 'report';
  await interaction.deferReply(isPrivateCommand ? { flags: MessageFlags.Ephemeral } : {}).catch(() => null);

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
    anonymous: values.anonymous === true,
    repliedMessageAuthorId: null,
    interaction,
    reply: async (payload) => {
      const p: CommandReplyPayload = typeof payload === 'string' ? { content: payload } : payload;
      const body = toReplyBody(p, cfg);
      const isPrivate = p.ephemeral || p.silent;
      if (isPrivateCommand && !responded) {
        await interaction.editReply(body).catch(() => null);
      } else if (isPrivate && !responded && (interaction.deferred || interaction.replied)) {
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
    await interaction
      .editReply({ content: handled ? tr(ctx.config, 'Done.') : tr(ctx.config, 'This command is not available.') })
      .catch(() => null);
  }
}

export async function handleSlashAutocomplete(interaction: AutocompleteInteraction): Promise<void> {
  const focused = interaction.options.getFocused(true);
  const option = slashOptionsFor(interaction.commandName, interaction.options.getSubcommand(false)).find(
    (o) => o.name === focused.name
  );
  const cfg = interaction.guild ? await getGuildConfig(interaction.guild.id) : {};
  const suggestions = option?.duration
    ? suggestDurations(focused.value, option.duration, interaction.commandName === 'slowmode', cfg)
    : suggestFrom(focused.value, option?.suggestions ?? [], cfg);
  await interaction.respond(suggestions).catch(() => null);
}
