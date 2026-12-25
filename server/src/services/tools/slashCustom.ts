import { BUILT_IN_COMMANDS, FUN_COMMANDS } from '@nightbot/shared';
import {
  ApplicationCommandType,
  InteractionContextType,
  SlashCommandBuilder,
  type Client,
  type Guild,
  type RESTPostAPIApplicationCommandsJSONBody,
} from 'discord.js';
import { CustomCommandModel } from '../../db/models/Automation.js';
import { getGuildConfig } from '../guildConfigCache.js';

export const MAX_SLASH_CUSTOM = 50;
const SLASH_NAME = /^[-_\p{L}\p{N}]{1,32}$/u;
const taken = new Set([...BUILT_IN_COMMANDS, ...FUN_COMMANDS].map((c) => c.name));

/** Why a command cannot be a slash command, or null. */
export function slashNameProblem(name: string): string | null {
  if (!SLASH_NAME.test(name) || name !== name.toLowerCase()) {
    return 'A slash command name needs small letters, numbers, - or _ only.';
  }
  return taken.has(name) ? 'NightBot already has a slash command with this name.' : null;
}

interface Row {
  name: string;
  description?: string;
  requiredArgs?: number;
}

export function slashBody(rows: Row[]): RESTPostAPIApplicationCommandsJSONBody[] {
  return rows
    .filter((r) => !slashNameProblem(r.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, MAX_SLASH_CUSTOM)
    .map((r) =>
      new SlashCommandBuilder()
        .setName(r.name)
        .setDescription((r.description || r.name).slice(0, 100))
        .setContexts(InteractionContextType.Guild)
        .addStringOption((o) =>
          o
            .setName('text')
            .setDescription('Text for the command')
            .setRequired((r.requiredArgs ?? 0) > 0)
        )
        .toJSON()
    );
}

/** What each server was last given, so Discord is only asked when something changed. */
const applied = new Map<string, string>();

async function syncGuild(guild: Guild): Promise<void> {
  const cfg = await getGuildConfig(guild.id);
  const rows = cfg.enabledPlugins?.['custom-commands']
    ? await CustomCommandModel.find({ guildId: guild.id, enabled: true, trigger: { $in: ['slash', 'both'] } }).lean()
    : [];
  const body = slashBody(rows as unknown as Row[]);
  const wanted = JSON.stringify(body);
  if (applied.get(guild.id) === wanted) return;
  // After a start, a server with nothing to add is only written to when Discord still holds old ones.
  if (!applied.has(guild.id) && body.length === 0) {
    const old = await guild.commands.fetch();
    if (!old.some((c) => c.type === ApplicationCommandType.ChatInput)) {
      applied.set(guild.id, wanted);
      return;
    }
  }
  await guild.commands.set(body);
  applied.set(guild.id, wanted);
}

const running = new Map<string, Promise<void>>();

export function syncSlashCommands(guild: Guild): Promise<void> {
  // One at a time per server, so an older list cannot land after a newer one.
  const next = (running.get(guild.id) ?? Promise.resolve())
    .then(() => syncGuild(guild))
    .catch((err) => console.warn(`[NightBot] Could not set slash commands in ${guild.id}:`, err?.message ?? err));
  running.set(guild.id, next);
  return next;
}

let checkedAt = 0;
export async function syncAllSlashCommands(client: Client, now = Date.now()): Promise<void> {
  if (now - checkedAt < 60_000) return;
  checkedAt = now;
  for (const guild of client.guilds.cache.values()) if (guild.available) await syncSlashCommands(guild);
}
