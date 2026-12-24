import type { Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import {
  BUILT_IN_COMMANDS,
  DISCORD_LIMITS,
  GuildCoreSettingsSchema,
  type CommandOverrideConfig,
  type DashboardPermissionsConfig,
} from '@nightbot/shared';
import { translateDefaultColumns, translateDefaultTexts } from '../../i18n/defaultTexts.js';
import { languageOf } from '../../i18n/index.js';
import { applyBotGuildProfile } from '../../services/botProfileService.js';
import { updateGuildConfig } from '../../services/guildConfigCache.js';
import { recordUsageLog } from '../../services/usageLogService.js';
import { requireGuildRbac } from '../middleware/auth.js';
import { containsMongoOperators, isPlainObject, isSnowflake, isSnowflakeArray, isStringArray } from '../validation.js';

/** Shared checks for single and bulk command-override bodies. */
function checkOverrideBody(body: Record<string, unknown>): string | null {
  if (body.enabled !== undefined && typeof body.enabled !== 'boolean') return 'enabled must be true or false.';
  if (body.aliases !== undefined && !isStringArray(body.aliases, 50)) return 'aliases must be a list of words.';
  for (const key of ['requiredRoles', 'ignoredRoles', 'requiredChannels', 'ignoredChannels']) {
    if (body[key] !== undefined && !isSnowflakeArray(body[key], 250)) return `${key} must be a list of IDs.`;
  }
  if (body.noPermissionMessage !== undefined && typeof body.noPermissionMessage !== 'string') {
    return 'noPermissionMessage must be text.';
  }
  return null;
}

export async function registerSettingsRoutes(app: FastifyInstance, discordClient: Client) {
  app.get(
    '/api/v1/guilds/:guildId/settings',
    { preHandler: [requireGuildRbac(discordClient, 'settings', 'view')] },
    async (req) => ({
      core: req.guildConfig!.core,
      dashboardPermissions: req.guildConfig!.dashboardPermissions,
      enabledPlugins: req.guildConfig!.enabledPlugins,
    })
  );

  app.patch(
    '/api/v1/guilds/:guildId/settings/core',
    { preHandler: [requireGuildRbac(discordClient, 'settings', 'edit')] },
    async (req, reply) => {
      const { guildId } = req.params as { guildId: string };
      const parsed = GuildCoreSettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }

      const guild = discordClient.guilds.cache.get(guildId)!;
      const nextCore = parsed.data;
      const prevProfile = req.guildConfig!.core.botProfile ?? { nickname: '', avatarUrl: '', bannerUrl: '', bio: '' };
      if (nextCore.botProfile.nickname !== prevProfile.nickname) {
        await guild.members.me?.setNickname(nextCore.botProfile.nickname || null).catch(() => null);
      }

      // Per-server avatar / banner / bio for the bot.
      const profileWarnings: string[] = [];
      const profileChanged =
        nextCore.botProfile.avatarUrl !== prevProfile.avatarUrl ||
        nextCore.botProfile.bannerUrl !== prevProfile.bannerUrl ||
        nextCore.botProfile.bio !== prevProfile.bio;
      if (profileChanged) {
        const result = await applyBotGuildProfile(discordClient, guildId, {
          avatarUrl:
            nextCore.botProfile.avatarUrl !== prevProfile.avatarUrl ? (nextCore.botProfile.avatarUrl ?? '') : undefined,
          bannerUrl:
            nextCore.botProfile.bannerUrl !== prevProfile.bannerUrl ? (nextCore.botProfile.bannerUrl ?? '') : undefined,
          bio: nextCore.botProfile.bio !== prevProfile.bio ? (nextCore.botProfile.bio ?? '') : undefined,
        });
        profileWarnings.push(...result.warnings);
      }

      const newLanguage = nextCore.language !== languageOf(req.guildConfig!);
      const translated = newLanguage ? translateDefaultTexts(req.guildConfig!, nextCore.language) : {};
      if (newLanguage) await translateDefaultColumns(guildId, nextCore.language);
      const updated = await updateGuildConfig(guildId, { $set: { core: nextCore, ...translated } });
      await recordUsageLog({
        guildId,
        kind: 'dashboard',
        actorId: req.authUser!.userId,
        actorTag: req.authUser!.username,
        summary: 'Updated Core Settings',
        dangerous: false,
      });
      return { core: updated.core, warnings: profileWarnings };
    }
  );

  app.put(
    '/api/v1/guilds/:guildId/settings/permissions',
    { preHandler: [requireGuildRbac(discordClient, 'settings', 'edit')] },
    async (req, reply) => {
      const { guildId } = req.params as { guildId: string };
      // Dashboard access control can only be changed by Discord admins, so a user who was
      // delegated "settings: edit" cannot grant themselves (or anyone) more access.
      const actor = req.guildActor!;
      if (!actor.isAdminOrManageGuild) {
        return reply.code(403).send({
          error: 'ADMIN_REQUIRED',
          message: 'Only the server owner and administrators can change dashboard permissions.',
        });
      }

      const body = (req.body ?? {}) as Partial<DashboardPermissionsConfig>;
      const entries = Array.isArray(body.entries) ? body.entries : [];
      if (entries.length > DISCORD_LIMITS.DASHBOARD_MAX_RBAC_ENTRIES) {
        return reply.code(400).send({ error: 'TOO_MANY_RBAC_ENTRIES' });
      }
      if (body.managerRoles !== undefined && !isSnowflakeArray(body.managerRoles, 100)) {
        return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'managerRoles must be a list of role IDs.' });
      }
      for (const entry of entries) {
        if (
          !isPlainObject(entry) ||
          typeof entry.id !== 'string' ||
          entry.id.length > 64 ||
          (entry.targetType !== 'user' && entry.targetType !== 'role') ||
          !isSnowflake(entry.targetId) ||
          (entry.pages !== undefined && !isPlainObject(entry.pages)) ||
          (entry.syncedToEntryId !== undefined &&
            entry.syncedToEntryId !== null &&
            typeof entry.syncedToEntryId !== 'string')
        ) {
          return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'Invalid permission entry.' });
        }
      }
      if (containsMongoOperators(body)) {
        return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'Field names may not start with "$".' });
      }

      const nextPerms: DashboardPermissionsConfig = {
        lockToOwnerOnly: actor.isOwner
          ? Boolean(body.lockToOwnerOnly)
          : req.guildConfig!.dashboardPermissions.lockToOwnerOnly,
        managerRoles: body.managerRoles ?? [],
        entries,
      };

      const updated = await updateGuildConfig(guildId, {
        $set: { dashboardPermissions: nextPerms },
      });

      await recordUsageLog({
        guildId,
        kind: 'dashboard',
        actorId: req.authUser!.userId,
        actorTag: req.authUser!.username,
        summary: 'Updated Dashboard Permissions (RBAC)',
        dangerous: true,
      });

      return { dashboardPermissions: updated.dashboardPermissions };
    }
  );

  app.get(
    '/api/v1/guilds/:guildId/commands',
    { preHandler: [requireGuildRbac(discordClient, 'commands', 'view')] },
    async (req) => {
      const overrides = req.guildConfig!.commands ?? {};
      const list = BUILT_IN_COMMANDS.map((meta) => ({
        meta,
        override: overrides[meta.name] ?? {
          enabled: true,
          aliases: [],
          requiredRoles: [],
          ignoredRoles: [],
          requiredChannels: [],
          ignoredChannels: [],
          noPermissionMessage: '',
        },
      }));
      return { commands: list };
    }
  );

  app.put(
    '/api/v1/guilds/:guildId/commands/:cmdName',
    { preHandler: [requireGuildRbac(discordClient, 'commands', 'edit')] },
    async (req, reply) => {
      const { guildId, cmdName } = req.params as { guildId: string; cmdName: string };
      const meta = BUILT_IN_COMMANDS.find((c) => c.name === cmdName);
      if (!meta) {
        return reply.code(404).send({ error: 'COMMAND_NOT_FOUND' });
      }

      const body = (req.body ?? {}) as Partial<CommandOverrideConfig>;
      const problem = checkOverrideBody(body);
      if (problem) return reply.code(400).send({ error: 'VALIDATION_ERROR', message: problem });
      const nextOverride: CommandOverrideConfig = {
        enabled: meta.canDisable ? (body.enabled ?? true) : true,
        aliases: (body.aliases ?? [])
          .map((a) => a.trim().toLowerCase())
          .filter((a) => a && a.length <= 32 && !/\s/.test(a))
          .slice(0, DISCORD_LIMITS.COMMAND_MAX_ALIASES),
        requiredRoles: body.requiredRoles ?? [],
        ignoredRoles: body.ignoredRoles ?? [],
        requiredChannels: body.requiredChannels ?? [],
        ignoredChannels: body.ignoredChannels ?? [],
        noPermissionMessage: (body.noPermissionMessage ?? '').slice(0, 500),
      };

      const updated = await updateGuildConfig(guildId, {
        $set: { [`commands.${cmdName}`]: nextOverride },
      });

      await recordUsageLog({
        guildId,
        kind: 'dashboard',
        actorId: req.authUser!.userId,
        actorTag: req.authUser!.username,
        summary: `Updated built-in command settings for "${cmdName}"`,
        dangerous: meta.category === 'admin' || meta.category === 'moderation',
      });

      return { commandName: cmdName, override: updated.commands[cmdName] };
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/commands/bulk',
    { preHandler: [requireGuildRbac(discordClient, 'commands', 'edit')] },
    async (req, reply) => {
      const { guildId } = req.params as { guildId: string };
      const rawBody = (req.body ?? {}) as Record<string, unknown>;
      const { commandNames, enabled, requiredRoles, ignoredRoles, requiredChannels, ignoredChannels } = rawBody as {
        commandNames: string[];
        enabled?: boolean;
        requiredRoles?: string[];
        ignoredRoles?: string[];
        requiredChannels?: string[];
        ignoredChannels?: string[];
      };
      if (!isStringArray(commandNames, 200)) {
        return reply
          .code(400)
          .send({ error: 'VALIDATION_ERROR', message: 'commandNames must be a list of command names.' });
      }
      const problem = checkOverrideBody(rawBody);
      if (problem) return reply.code(400).send({ error: 'VALIDATION_ERROR', message: problem });

      const existing = { ...(req.guildConfig!.commands ?? {}) };
      for (const name of commandNames ?? []) {
        const meta = BUILT_IN_COMMANDS.find((c) => c.name === name);
        if (!meta) continue;
        const cur = existing[name] ?? {
          enabled: true,
          aliases: [],
          requiredRoles: [],
          ignoredRoles: [],
          requiredChannels: [],
          ignoredChannels: [],
        };
        existing[name] = {
          ...cur,
          enabled: typeof enabled === 'boolean' && meta.canDisable ? enabled : cur.enabled,
          requiredRoles: requiredRoles ?? cur.requiredRoles,
          ignoredRoles: ignoredRoles ?? cur.ignoredRoles,
          requiredChannels: requiredChannels ?? cur.requiredChannels,
          ignoredChannels: ignoredChannels ?? cur.ignoredChannels,
        };
      }

      await updateGuildConfig(guildId, { $set: { commands: existing } });
      await recordUsageLog({
        guildId,
        kind: 'dashboard',
        actorId: req.authUser!.userId,
        actorTag: req.authUser!.username,
        summary: `Bulk edited ${(commandNames ?? []).length} commands`,
      });
      return { ok: true, count: (commandNames ?? []).length };
    }
  );
}
