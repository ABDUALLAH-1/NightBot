import {
  Client,
  GatewayIntentBits,
  Partials,
  REST,
  Routes,
  SlashCommandBuilder,
  ContextMenuCommandBuilder,
  ApplicationCommandType,
  InteractionContextType,
  PermissionFlagsBits,
} from 'discord.js';
import { BUILT_IN_COMMANDS, CONTEXT_MENU_COMMANDS, FUN_COMMANDS } from '@nightbot/shared';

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
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.GuildMessageReactions,
      GatewayIntentBits.DirectMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.AutoModerationConfiguration,
      GatewayIntentBits.AutoModerationExecution,
    ],
    partials: [
      Partials.Message,
      Partials.Channel,
      Partials.Reaction,
      Partials.GuildMember,
      Partials.User,
    ],
  });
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

    // Provide a flexible optional query/input string option so every command works seamlessly via /command
    if (cmd.name !== 'ping' && cmd.name !== 'uptime' && cmd.name !== 'status' && cmd.name !== 'shard' && cmd.name !== 'info' && cmd.name !== 'serverinfo' && cmd.name !== 'membercount' && cmd.name !== 'listmods' && cmd.name !== 'locked' && cmd.name !== 'getroles') {
      builder.addStringOption((opt) =>
        opt
          .setName('input')
          .setDescription(`Arguments for /${cmd.name} (e.g. ${cmd.examples[0] ?? cmd.usages[0]})`.slice(0, 100))
          .setRequired(false)
      );
    }
    return builder.toJSON();
  });

  const MOD_CONTEXT_COMMANDS = new Set(['Ban User', 'Mute User', 'View Modlogs', 'View Points', 'Update Roblox']);
  const ctxDefs = CONTEXT_MENU_COMMANDS.map((c) => {
    const builder = new ContextMenuCommandBuilder()
      .setName(c.defaultName)
      .setType(c.type === 'user' ? ApplicationCommandType.User : ApplicationCommandType.Message)
      .setContexts(InteractionContextType.Guild);
    if (MOD_CONTEXT_COMMANDS.has(c.defaultName)) builder.setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers);
    return builder.toJSON();
  });

  return [...slashDefs, ...ctxDefs];
}

export async function syncApplicationCommands(
  token: string,
  clientId: string,
  guildId?: string
): Promise<number> {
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
