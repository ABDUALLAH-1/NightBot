import {
  Client,
  GatewayIntentBits,
  Partials,
  REST,
  Routes,
  SlashCommandBuilder,
  type SlashCommandSubcommandBuilder,
  ContextMenuCommandBuilder,
  ApplicationCommandType,
  InteractionContextType,
  PermissionFlagsBits,
} from 'discord.js';
import { BUILT_IN_COMMANDS, CONTEXT_MENU_COMMANDS, FUN_COMMANDS } from '@nightbot/shared';
import { SERVER_CHANNEL_TYPES, SLASH_COMMANDS, type SlashOption } from './commands/slashOptions.js';

export function createDiscordClient(): Client {
  return new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildModeration,
      GatewayIntentBits.GuildExpressions,
      GatewayIntentBits.GuildIntegrations,
      GatewayIntentBits.GuildInvites,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.GuildScheduledEvents,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.GuildMessageReactions,
      GatewayIntentBits.DirectMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.AutoModerationConfiguration,
      GatewayIntentBits.AutoModerationExecution,
    ],
    partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.GuildMember, Partials.User],
  });
}

function addSlashOption(builder: SlashCommandBuilder | SlashCommandSubcommandBuilder, option: SlashOption): void {
  const base = <T extends { setName(n: string): T; setDescription(d: string): T; setRequired(r: boolean): T }>(
    o: T
  ): T =>
    o
      .setName(option.name)
      .setDescription(option.description)
      .setRequired(option.required ?? false);

  switch (option.type) {
    case 'user':
      builder.addUserOption(base);
      break;
    case 'role':
      builder.addRoleOption(base);
      break;
    case 'boolean':
      builder.addBooleanOption(base);
      break;
    case 'channel':
      builder.addChannelOption((o) => base(o).addChannelTypes(...SERVER_CHANNEL_TYPES));
      break;
    case 'integer':
      builder.addIntegerOption((o) => {
        base(o);
        if (option.min !== undefined) o.setMinValue(option.min);
        if (option.max !== undefined) o.setMaxValue(option.max);
        return o;
      });
      break;
    case 'string':
      builder.addStringOption((o) => {
        base(o);
        if (option.choices) o.addChoices(...option.choices);
        if (option.max !== undefined) o.setMaxLength(option.max);
        if (option.duration || option.suggestions) o.setAutocomplete(true);
        return o;
      });
      break;
  }
}

export function buildSlashCommandPayloads() {
  const slashDefs = [...BUILT_IN_COMMANDS, ...FUN_COMMANDS].map((cmd) => {
    const builder = new SlashCommandBuilder()
      .setName(cmd.name)
      .setDescription(cmd.description.slice(0, 100))
      .setContexts(InteractionContextType.Guild);

    // Hide moderator/admin commands from regular members in Discord's command picker.
    // (The bot still checks permissions itself; server admins can re-grant via Integrations settings.)
    const level = 'defaultPermission' in cmd ? cmd.defaultPermission : 'everyone';
    if (level === 'admin') {
      builder.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);
    } else if (level === 'moderator' || cmd.name === 'say') {
      builder.setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers);
    }

    const spec = SLASH_COMMANDS[cmd.name];
    for (const option of spec?.options ?? []) addSlashOption(builder, option);
    for (const [name, sub] of Object.entries(spec?.subcommands ?? {})) {
      builder.addSubcommand((subBuilder) => {
        subBuilder.setName(name).setDescription(sub.description);
        for (const option of sub.options ?? []) addSlashOption(subBuilder, option);
        return subBuilder;
      });
    }
    return builder.toJSON();
  });

  const MOD_CONTEXT_COMMANDS = new Set(['Ban User', 'Mute User', 'View Modlogs', 'View Points', 'Update Roblox']);
  const ctxDefs = CONTEXT_MENU_COMMANDS.map((c) => {
    const builder = new ContextMenuCommandBuilder()
      .setName(c.defaultName)
      .setType(c.type === 'user' ? ApplicationCommandType.User : ApplicationCommandType.Message)
      .setContexts(InteractionContextType.Guild);
    if (MOD_CONTEXT_COMMANDS.has(c.defaultName))
      builder.setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers);
    return builder.toJSON();
  });

  return [...slashDefs, ...ctxDefs];
}

export async function syncApplicationCommands(token: string, clientId: string, guildId?: string): Promise<number> {
  const rest = new REST({ version: '10' }).setToken(token);
  const body = buildSlashCommandPayloads();
  if (guildId) {
    await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body });
  } else {
    // A bulk overwrite replaces every command type, including the PRIMARY_ENTRY_POINT
    // command Discord creates automatically when Activities are enabled. Preserve that
    // command, otherwise Discord rejects the whole sync with error 50240.
    const existing = (await rest.get(Routes.applicationCommands(clientId))) as Array<{
      type: number;
      name: string;
      description?: string;
      handler?: number;
      integration_types?: number[];
      contexts?: number[] | null;
    }>;
    const entryPoints = existing
      .filter((cmd) => cmd.type === ApplicationCommandType.PrimaryEntryPoint)
      .map((cmd) => ({
        type: ApplicationCommandType.PrimaryEntryPoint,
        name: cmd.name,
        description: cmd.description ?? '',
        ...(cmd.handler !== undefined ? { handler: cmd.handler } : {}),
        ...(cmd.integration_types ? { integration_types: cmd.integration_types } : {}),
        ...(cmd.contexts ? { contexts: cmd.contexts } : {}),
      }));
    await rest.put(Routes.applicationCommands(clientId), { body: [...entryPoints, ...body] });
  }
  return body.length;
}
