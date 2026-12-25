import { slashNameProblem, syncSlashCommands, MAX_SLASH_CUSTOM } from '../../services/tools/slashCustom.js';
import type { Client, MessageCreateOptions, TextChannel } from 'discord.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import {
  AutoReplySchema,
  BanAppealConfigSchema,
  BirthdaysConfigSchema,
  AutoPurgeSchema,
  CustomCommandSchema,
  GiveawaysConfigSchema,
  EconomyConfigSchema,
  InviteTrackerConfigSchema,
  JoinVerificationConfigSchema,
  LevelsConfigSchema,
  NightNewsConfigSchema,
  PLUGINS_REGISTRY,
  SecurityConfigSchema,
  SocialAlertsConfigSchema,
  TicketsConfigSchema,
  VoiceConfigSchema,
  WelcomeCardSchema,
  type DashboardPageKey,
  type MessagePayload,
  type RbacAction,
} from '@nightbot/shared';
import {
  AutoReplyModel,
  CommandCategoryModel,
  CustomCommandModel,
  ReactionRolePanelModel,
  RecurringReminderModel,
  SavedMessageModel,
} from '../../db/models/Automation.js';
import {
  RobloxExclusionModel,
  RobloxLinkModel,
  SuggestionColumnModel,
  SuggestionModel,
} from '../../db/models/Community.js';
import { defaultSections } from '../../db/models/GuildConfig.js';
import { MemberNoteModel, ModCaseModel } from '../../db/models/Moderation.js';
import { announceNightNews } from '../../bot/plugins/nightNews.js';
import { computeNextRecurringRun, type RecurringIntervalUnit } from '../../scheduler/taskScheduler.js';
import { editModCaseReason, voidModCase } from '../../services/caseService.js';
import { createCommandExport, resolveCommandExport } from '../../services/exportCodeService.js';
import { updateGuildConfig } from '../../services/guildConfigCache.js';
import { renderMessagePayload } from '../../services/messageRenderer.js';
import { panelButtonRows, panelMenuRow, type PanelRoleEntry } from '../../bot/plugins/reactionRoles.js';
import { postRobloxPrompt } from '../../bot/plugins/robloxPrompt.js';
import { searchRobloxUsers } from '../../services/robloxService.js';
import { syncMemberEverywhere } from '../../services/robloxSync.js';
import {
  cancelVerification,
  confirmVerification,
  getPendingVerification,
  startVerification,
  VERIFICATION_TTL_MS,
} from '../../services/robloxVerification.js';
import { DEFAULT_COLUMNS } from '../../i18n/defaultTexts.js';
import { tr } from '../../i18n/index.js';
import { isTurnstileReady } from '../../services/turnstile.js';
import { recordUsageLog } from '../../services/usageLogService.js';
import { requireAuth, requireGuildRbac, runGuildRbacCheck } from '../middleware/auth.js';
import { createRateLimiter } from '../rateLimit.js';
import {
  applySectionPatch,
  containsMongoOperators,
  isBodyTooLarge,
  isGuildChannel,
  isPlainObject,
  isSnowflake,
  isSnowflakeArray,
  OPTIONAL_SECTION_FIELDS,
  rejectUnsafeRoles,
  stripReserved,
  validateSectionPatch,
} from '../validation.js';

export const SECTION_PAGE_MAP: Record<string, DashboardPageKey> = {
  automod: 'automod',
  autoPunish: 'auto-punish',
  autoSlowmode: 'auto-slowmode',
  banAppeal: 'ban-appeal',
  birthdays: 'birthdays',
  giveaways: 'giveaways',
  economy: 'economy',
  inviteTracker: 'invite-tracker',
  joinVerification: 'join-verification',
  levels: 'levels',
  logging: 'logging',
  moderation: 'moderation',
  nightNews: 'nightnews',
  report: 'report',
  roblox: 'roblox',
  security: 'security',
  socialAlerts: 'social-alerts',
  starboard: 'starboard',
  suggestions: 'suggestions',
  tickets: 'tickets',
  voice: 'voice',
  welcome: 'welcome',
};

/** Sections whose values are checked in full, not only by type. */
const SECTION_SCHEMAS: Record<string, z.ZodObject> = {
  banAppeal: BanAppealConfigSchema,
  birthdays: BirthdaysConfigSchema,
  giveaways: GiveawaysConfigSchema,
  economy: EconomyConfigSchema,
  inviteTracker: InviteTrackerConfigSchema,
  joinVerification: JoinVerificationConfigSchema,
  levels: LevelsConfigSchema,
  nightNews: NightNewsConfigSchema,
  security: SecurityConfigSchema,
  socialAlerts: SocialAlertsConfigSchema,
  tickets: TicketsConfigSchema,
  voice: VoiceConfigSchema,
};

const INTERVAL_UNITS: RecurringIntervalUnit[] = ['minutes', 'hours', 'days', 'weeks', 'months'];
const AUTO_DELETE_MODES = ['none', 'sticky_if_not_bottom', 'always_delete_resend'];

/** RBAC for /config/:section uses the plugin's own page key, not "overview". */
function requireSectionRbac(discordClient: Client, action: RbacAction) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const { section } = req.params as { section: string };
    const pageKey = SECTION_PAGE_MAP[section];
    if (!pageKey) {
      return reply.code(404).send({ error: 'UNKNOWN_CONFIG_SECTION' });
    }
    await runGuildRbacCheck(discordClient, req, reply, pageKey, action);
  };
}

function badRequest(reply: FastifyReply, error: string, message: string) {
  return reply.code(400).send({ error, message });
}

/** "autoPunish" -> "Auto Punish" */
const pluginNameOf = (section: string) =>
  PLUGINS_REGISTRY.find((p) => p.id.replaceAll('-', '') === section.toLowerCase())?.defaultName ?? section;

function log(req: FastifyRequest, summary: string, dangerous = false) {
  const { guildId } = req.params as { guildId: string };
  return recordUsageLog({
    guildId,
    kind: 'dashboard',
    actorId: req.authUser!.userId,
    actorTag: req.authUser!.username,
    summary: summary.slice(0, 200),
    dangerous,
  });
}

/** Common checks for free-form document bodies (reaction roles, saved messages, reminders). */
function sanitizeDocBody(req: FastifyRequest, reply: FastifyReply): Record<string, unknown> | null {
  const raw = req.body;
  if (!isPlainObject(raw)) {
    void badRequest(reply, 'VALIDATION_ERROR', 'Request body must be an object.');
    return null;
  }
  if (isBodyTooLarge(raw)) {
    void badRequest(reply, 'BODY_TOO_LARGE', 'This item is too large.');
    return null;
  }
  if (containsMongoOperators(raw)) {
    void badRequest(reply, 'VALIDATION_ERROR', 'Field names may not start with "$".');
    return null;
  }
  return stripReserved(raw, [
    'publishedChannelId',
    'publishedMessageId',
    'messageId',
    'lastMessageId',
    'nightNewsRoles',
  ]);
}

function checkName(body: Record<string, unknown>, required: boolean): string | null {
  if (body.name === undefined) return required ? 'A name is required.' : null;
  if (typeof body.name !== 'string' || !body.name.trim() || body.name.length > 100) {
    return 'Name must be 1-100 characters.';
  }
  return null;
}

function checkChannel(req: FastifyRequest, body: Record<string, unknown>, required: boolean): string | null {
  if (body.channelId === undefined) return required ? 'A channel is required.' : null;
  if (!isGuildChannel(req.guildActor!.guild, body.channelId)) return 'Channel must be a channel in this server.';
  return null;
}

function checkReactionRoleEntries(body: Record<string, unknown>): string | null {
  if (body.roles === undefined) return null;
  if (!Array.isArray(body.roles) || body.roles.length > 25) return 'roles must be a list of up to 25 entries.';
  for (const entry of body.roles) {
    if (!isPlainObject(entry) || !isSnowflake(entry.roleId)) return 'Every reaction role entry needs a valid roleId.';
  }
  for (const key of ['globalAllowedRoles', 'globalIgnoredRoles'] as const) {
    if (body[key] !== undefined && !isSnowflakeArray(body[key])) return `${key} must be a list of role IDs.`;
  }
  return null;
}

function checkReminderFields(body: Record<string, unknown>): string | null {
  if (body.intervalValue !== undefined) {
    const v = Number(body.intervalValue);
    if (!Number.isInteger(v) || v < 1 || v > 1000) return 'intervalValue must be a whole number between 1 and 1000.';
  }
  if (body.intervalUnit !== undefined && !INTERVAL_UNITS.includes(body.intervalUnit as RecurringIntervalUnit)) {
    return `intervalUnit must be one of: ${INTERVAL_UNITS.join(', ')}.`;
  }
  if (
    body.daysOfWeek !== undefined &&
    !(Array.isArray(body.daysOfWeek) && body.daysOfWeek.every((d) => Number.isInteger(d) && d >= 0 && d <= 6))
  ) {
    return 'daysOfWeek must be a list of numbers 0-6.';
  }
  if (body.autoDeleteMode !== undefined && !AUTO_DELETE_MODES.includes(String(body.autoDeleteMode))) {
    return `autoDeleteMode must be one of: ${AUTO_DELETE_MODES.join(', ')}.`;
  }
  if (body.enabled !== undefined && typeof body.enabled !== 'boolean') return 'enabled must be true or false.';
  if (body.intervalUnit === 'minutes' && body.intervalValue !== undefined && Number(body.intervalValue) < 5) {
    return 'Reminders cannot repeat more often than every 5 minutes.';
  }
  return null;
}

/** Why this command cannot be a slash command in this server, or null. */
async function slashProblem(
  guildId: string,
  cmd: { name: string; trigger: string },
  id?: string
): Promise<string | null> {
  if (cmd.trigger === 'typed') return null;
  const name = slashNameProblem(cmd.name);
  if (name) return name;
  const others = await CustomCommandModel.countDocuments({
    guildId,
    trigger: { $in: ['slash', 'both'] },
    ...(id ? { _id: { $ne: id } } : {}),
  });
  return others >= MAX_SLASH_CUSTOM ? 'A server can have 50 slash custom commands.' : null;
}

export async function registerPluginRoutes(app: FastifyInstance, discordClient: Client) {
  const verifyLimiter = createRateLimiter('roblox-verify', 10, 60_000);

  // 1. Generic section config GET & PATCH across all configurable plugins
  app.get(
    '/api/v1/guilds/:guildId/config/:section',
    { preHandler: [requireSectionRbac(discordClient, 'view')] },
    async (req) => {
      const { section } = req.params as { section: string };
      const cfg = req.guildConfig as unknown as Record<string, unknown>;
      return { section, data: cfg[section] };
    }
  );

  app.patch(
    '/api/v1/guilds/:guildId/config/:section',
    { preHandler: [requireSectionRbac(discordClient, 'edit')] },
    async (req, reply) => {
      const { guildId, section } = req.params as { guildId: string; section: string };
      const body = req.body;
      if (!isPlainObject(body)) return badRequest(reply, 'VALIDATION_ERROR', 'Request body must be an object.');
      if (isBodyTooLarge(body)) return badRequest(reply, 'BODY_TOO_LARGE', 'These settings are too large.');
      if (containsMongoOperators(body))
        return badRequest(reply, 'VALIDATION_ERROR', 'Field names may not start with "$".');

      const existing = ((req.guildConfig as unknown as Record<string, unknown>)[section] ?? {}) as Record<
        string,
        unknown
      >;
      const defaults = (defaultSections()[section] ?? {}) as Record<string, unknown>;
      const optional = OPTIONAL_SECTION_FIELDS[section];
      const shapeError = validateSectionPatch({ ...defaults, ...existing }, body, optional);
      if (shapeError) return reply.code(400).send(shapeError);

      const schema = SECTION_SCHEMAS[section];
      if (schema) {
        const parsed = schema.partial().safeParse(applySectionPatch({}, body, optional));
        if (!parsed.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }
      if (section === 'joinVerification' && body.method === 'website' && !isTurnstileReady()) {
        return badRequest(
          reply,
          'WEBSITE_CHECK_NOT_READY',
          'The website check needs the Cloudflare Turnstile keys in the .env file of the bot first.'
        );
      }

      // Granting moderator powers is itself a privilege: only Discord admins may change it.
      if (
        section === 'moderation' &&
        body.moderatorRoles !== undefined &&
        JSON.stringify(body.moderatorRoles) !== JSON.stringify(existing.moderatorRoles ?? []) &&
        !req.guildActor!.isAdminOrManageGuild
      ) {
        return reply.code(403).send({
          error: 'ADMIN_REQUIRED',
          message: 'Only server administrators can change which roles count as moderators.',
        });
      }

      if (section === 'moderation' && body.autoPurge !== undefined) {
        const rules = AutoPurgeSchema.safeParse(body.autoPurge);
        if (!rules.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', issues: rules.error.issues });
        // It deletes messages by itself, so only administrators set it up.
        if (
          JSON.stringify(body.autoPurge) !== JSON.stringify(existing.autoPurge ?? []) &&
          !req.guildActor!.isAdminOrManageGuild
        ) {
          return reply
            .code(403)
            .send({ error: 'ADMIN_REQUIRED', message: 'Only server administrators can change auto-purge.' });
        }
        const { guild } = req.guildActor!;
        if (rules.data.some((r) => r.channelId && !isGuildChannel(guild, r.channelId))) {
          return badRequest(reply, 'INVALID_CHANNEL', 'Pick a channel from this server.');
        }
      }

      // Autoroles, Roblox binds, form/suggestion role actions etc. must not hand out roles above the editor.
      if (rejectUnsafeRoles(req, reply, body)) return;

      if (section === 'welcome' && body.messages !== undefined) {
        // The rest of a Welcome message is free-form, but a card decides what the server draws.
        const cards = (Array.isArray(body.messages) ? body.messages : []).map((m) => (m as { card?: unknown })?.card);
        const issues = cards.flatMap((card) => (card ? (WelcomeCardSchema.safeParse(card).error?.issues ?? []) : []));
        if (issues.length > 0) return reply.code(400).send({ error: 'VALIDATION_ERROR', issues });
      }

      const merged = applySectionPatch(existing, body, optional);
      const updated = await updateGuildConfig(guildId, { $set: { [section]: merged } });

      await log(
        req,
        `Updated settings of "${pluginNameOf(section)}"`,
        ['automod', 'moderation', 'autoPunish', 'security', 'joinVerification', 'levels', 'economy'].includes(section)
      );

      return { section, data: (updated as unknown as Record<string, unknown>)[section] };
    }
  );

  // 2. Custom Commands + Categories + Export/Import
  app.get(
    '/api/v1/guilds/:guildId/custom-commands',
    { preHandler: [requireGuildRbac(discordClient, 'custom-commands', 'view')] },
    async (req) => {
      const { guildId } = req.params as { guildId: string };
      const [commands, categories] = await Promise.all([
        CustomCommandModel.find({ guildId }).sort({ name: 1 }).lean(),
        CommandCategoryModel.find({ guildId }).sort({ name: 1 }).lean(),
      ]);
      return { commands, categories };
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/custom-commands',
    { preHandler: [requireGuildRbac(discordClient, 'custom-commands', 'create')] },
    async (req, reply) => {
      const { guildId } = req.params as { guildId: string };
      const parsed = CustomCommandSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }
      const data = parsed.data as Record<string, unknown>;
      if (data.responseChannelId && !isGuildChannel(req.guildActor!.guild, data.responseChannelId)) {
        return badRequest(reply, 'INVALID_CHANNEL', 'Response channel must be a channel in this server.');
      }
      const refused = await slashProblem(guildId, parsed.data);
      if (refused) return badRequest(reply, 'VALIDATION_ERROR', refused);
      const created = await CustomCommandModel.create({ ...data, guildId });
      void syncSlashCommands(req.guildActor!.guild);
      await log(req, `Created custom command "${parsed.data.name}"`);
      return { command: created.toObject() };
    }
  );

  app.put(
    '/api/v1/guilds/:guildId/custom-commands/:cmdId',
    { preHandler: [requireGuildRbac(discordClient, 'custom-commands', 'edit')] },
    async (req, reply) => {
      const { guildId, cmdId } = req.params as { guildId: string; cmdId: string };
      const parsed = CustomCommandSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }
      const data = parsed.data as Record<string, unknown>;
      if (data.responseChannelId && !isGuildChannel(req.guildActor!.guild, data.responseChannelId)) {
        return badRequest(reply, 'INVALID_CHANNEL', 'Response channel must be a channel in this server.');
      }
      const refused = await slashProblem(guildId, parsed.data, cmdId);
      if (refused) return badRequest(reply, 'VALIDATION_ERROR', refused);
      const updated = await CustomCommandModel.findOneAndUpdate(
        { _id: cmdId, guildId },
        { $set: data },
        { returnDocument: 'after' }
      ).lean();
      if (!updated) return reply.code(404).send({ error: 'NOT_FOUND' });
      await log(req, `Edited custom command "${parsed.data.name}"`);
      void syncSlashCommands(req.guildActor!.guild);
      return { command: updated };
    }
  );

  app.delete(
    '/api/v1/guilds/:guildId/custom-commands/:cmdId',
    { preHandler: [requireGuildRbac(discordClient, 'custom-commands', 'delete')] },
    async (req) => {
      const { guildId, cmdId } = req.params as { guildId: string; cmdId: string };
      const res = await CustomCommandModel.deleteOne({ _id: cmdId, guildId });
      if (res.deletedCount) await log(req, 'Deleted a custom command');
      void syncSlashCommands(req.guildActor!.guild);
      return { ok: true };
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/custom-commands/:cmdId/export',
    { preHandler: [requireGuildRbac(discordClient, 'custom-commands', 'view')] },
    async (req, reply) => {
      const { guildId, cmdId } = req.params as { guildId: string; cmdId: string };
      const cmd = await CustomCommandModel.findOne({ _id: cmdId, guildId }).lean<Record<string, unknown> | null>();
      if (!cmd) return reply.code(404).send({ error: 'NOT_FOUND' });
      const { _id, guildId: _g, createdAt, updatedAt, responseChannelId, ...cleanPayload } = cmd;
      void _id;
      void _g;
      void createdAt;
      void updatedAt;
      void responseChannelId; // channel ids are server-specific; don't leak them into shared exports
      const code = await createCommandExport(String(cmdId), cleanPayload);
      return { code };
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/custom-commands/import',
    { preHandler: [requireGuildRbac(discordClient, 'custom-commands', 'create')] },
    async (req, reply) => {
      const { code } = (req.body ?? {}) as { code?: unknown };
      if (typeof code !== 'string' || !code.trim() || code.length > 64)
        return reply.code(400).send({ error: 'MISSING_CODE' });
      const payload = await resolveCommandExport(code.trim());
      if (!payload) return reply.code(404).send({ error: 'EXPORT_NOT_FOUND' });
      return { template: payload };
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/custom-commands/categories',
    { preHandler: [requireGuildRbac(discordClient, 'custom-commands', 'create')] },
    async (req) => {
      const { guildId } = req.params as { guildId: string };
      const { name } = (req.body ?? {}) as { name?: unknown };
      const clean = typeof name === 'string' && name.trim() ? name.trim().slice(0, 40) : 'General';
      const created = await CommandCategoryModel.create({ guildId, name: clean });
      return { category: created.toObject() };
    }
  );

  // 3. Auto Reply CRUD
  app.get(
    '/api/v1/guilds/:guildId/auto-replies',
    { preHandler: [requireGuildRbac(discordClient, 'auto-reply', 'view')] },
    async (req) => {
      const { guildId } = req.params as { guildId: string };
      return { items: await AutoReplyModel.find({ guildId }).sort({ createdAt: -1 }).lean() };
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/auto-replies',
    { preHandler: [requireGuildRbac(discordClient, 'auto-reply', 'create')] },
    async (req, reply) => {
      const { guildId } = req.params as { guildId: string };
      const parsed = AutoReplySchema.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      const data = parsed.data as Record<string, unknown>;
      if (data.responseChannelId && !isGuildChannel(req.guildActor!.guild, data.responseChannelId)) {
        return badRequest(reply, 'INVALID_CHANNEL', 'Response channel must be a channel in this server.');
      }
      const created = await AutoReplyModel.create({ ...data, guildId });
      await log(req, `Created auto reply "${parsed.data.name}"`);
      return { item: created.toObject() };
    }
  );

  app.put(
    '/api/v1/guilds/:guildId/auto-replies/:id',
    { preHandler: [requireGuildRbac(discordClient, 'auto-reply', 'edit')] },
    async (req, reply) => {
      const { guildId, id } = req.params as { guildId: string; id: string };
      const parsed = AutoReplySchema.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      const data = parsed.data as Record<string, unknown>;
      if (data.responseChannelId && !isGuildChannel(req.guildActor!.guild, data.responseChannelId)) {
        return badRequest(reply, 'INVALID_CHANNEL', 'Response channel must be a channel in this server.');
      }
      const updated = await AutoReplyModel.findOneAndUpdate(
        { _id: id, guildId },
        { $set: data },
        { returnDocument: 'after' }
      ).lean();
      if (!updated) return reply.code(404).send({ error: 'NOT_FOUND' });
      await log(req, `Edited auto reply "${parsed.data.name}"`);
      return { item: updated };
    }
  );

  app.delete(
    '/api/v1/guilds/:guildId/auto-replies/:id',
    { preHandler: [requireGuildRbac(discordClient, 'auto-reply', 'delete')] },
    async (req) => {
      const { guildId, id } = req.params as { guildId: string; id: string };
      const res = await AutoReplyModel.deleteOne({ _id: id, guildId });
      if (res.deletedCount) await log(req, 'Deleted an auto reply');
      return { ok: true };
    }
  );

  // 4. Reaction Roles CRUD & Publish
  app.get(
    '/api/v1/guilds/:guildId/reaction-roles',
    { preHandler: [requireGuildRbac(discordClient, 'reaction-roles', 'view')] },
    async (req) => ({
      items: await ReactionRolePanelModel.find({ guildId: (req.params as { guildId: string }).guildId }).lean(),
    })
  );

  app.post(
    '/api/v1/guilds/:guildId/reaction-roles',
    { preHandler: [requireGuildRbac(discordClient, 'reaction-roles', 'create')] },
    async (req, reply) => {
      const { guildId } = req.params as { guildId: string };
      const body = sanitizeDocBody(req, reply);
      if (!body) return;
      const problem = checkName(body, true) ?? checkChannel(req, body, true) ?? checkReactionRoleEntries(body);
      if (problem) return badRequest(reply, 'VALIDATION_ERROR', problem);
      if (rejectUnsafeRoles(req, reply, { roles: body.roles })) return;
      const created = await ReactionRolePanelModel.create({ ...body, guildId });
      await log(req, `Created reaction role panel "${String(body.name)}"`);
      return { item: created.toObject() };
    }
  );

  app.put(
    '/api/v1/guilds/:guildId/reaction-roles/:id',
    { preHandler: [requireGuildRbac(discordClient, 'reaction-roles', 'edit')] },
    async (req, reply) => {
      const { guildId, id } = req.params as { guildId: string; id: string };
      const body = sanitizeDocBody(req, reply);
      if (!body) return;
      const problem = checkName(body, false) ?? checkChannel(req, body, false) ?? checkReactionRoleEntries(body);
      if (problem) return badRequest(reply, 'VALIDATION_ERROR', problem);
      if (rejectUnsafeRoles(req, reply, { roles: body.roles })) return;
      const updated = await ReactionRolePanelModel.findOneAndUpdate(
        { _id: id, guildId },
        { $set: body },
        { returnDocument: 'after' }
      ).lean();
      if (!updated) return reply.code(404).send({ error: 'NOT_FOUND' });
      await log(req, 'Edited a reaction role panel');
      return { item: updated };
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/reaction-roles/:id/publish',
    { preHandler: [requireGuildRbac(discordClient, 'reaction-roles', 'edit')] },
    async (req, reply) => {
      const { guildId, id } = req.params as { guildId: string; id: string };
      const panel = await ReactionRolePanelModel.findOne({ _id: id, guildId });
      if (!panel) return reply.code(404).send({ error: 'NOT_FOUND' });

      const guild = discordClient.guilds.cache.get(guildId)!;
      const ch = await guild.channels.fetch(panel.channelId).catch(() => null);
      if (!ch || !ch.isTextBased() || ch.isDMBased() || ch.guildId !== guildId) {
        return reply.code(400).send({ error: 'INVALID_CHANNEL' });
      }

      const rendered = await renderMessagePayload(panel.message as MessagePayload, {
        scope: 'message_builder',
        guild: { id: guild.id, name: guild.name, memberCount: guild.memberCount },
      });

      const buttons =
        panel.creationType === 'buttons' ? panelButtonRows(guild, (panel.roles ?? []) as PanelRoleEntry[]) : [];
      const menu =
        panel.creationType === 'dropdown'
          ? panelMenuRow(
              guild,
              (panel.roles ?? []) as PanelRoleEntry[],
              Boolean(panel.maxOne),
              tr(req.guildConfig!, 'Pick a role')
            )
          : [];
      const panelRoles = ((panel.roles ?? []) as PanelRoleEntry[]).map((entry) => entry.roleId);
      const { announced, message } = announceNightNews(rendered, guild, panelRoles, req.guildConfig!);
      const components = [...(message.components ?? []), ...buttons, ...menu];
      const sent = await (ch as TextChannel).send({ ...message, components } as MessageCreateOptions);
      if (panel.creationType === 'reactions') {
        for (const entry of (panel.roles ?? []) as Array<{ emoji?: string }>) {
          if (entry.emoji) await sent.react(entry.emoji).catch(() => null);
        }
      }
      panel.messageId = sent.id;
      panel.nightNewsRoles = announced;
      await panel.save();
      await log(req, `Published reaction role panel "${panel.name}"`);
      return { ok: true, messageId: sent.id };
    }
  );

  app.delete(
    '/api/v1/guilds/:guildId/reaction-roles/:id',
    { preHandler: [requireGuildRbac(discordClient, 'reaction-roles', 'delete')] },
    async (req) => {
      const { guildId, id } = req.params as { guildId: string; id: string };
      const res = await ReactionRolePanelModel.deleteOne({ _id: id, guildId });
      if (res.deletedCount) await log(req, 'Deleted a reaction role panel');
      return { ok: true };
    }
  );

  // 5. Message Builder Saved Messages CRUD & Publish
  app.get(
    '/api/v1/guilds/:guildId/messages',
    { preHandler: [requireGuildRbac(discordClient, 'message-builder', 'view')] },
    async (req) => ({
      items: await SavedMessageModel.find({ guildId: (req.params as { guildId: string }).guildId }).lean(),
    })
  );

  app.post(
    '/api/v1/guilds/:guildId/messages',
    { preHandler: [requireGuildRbac(discordClient, 'message-builder', 'create')] },
    async (req, reply) => {
      const { guildId } = req.params as { guildId: string };
      const body = sanitizeDocBody(req, reply);
      if (!body) return;
      const problem = checkName(body, true) ?? checkChannel(req, body, true);
      if (problem) return badRequest(reply, 'VALIDATION_ERROR', problem);
      const created = await SavedMessageModel.create({ ...body, guildId });
      await log(req, `Created saved message "${String(body.name)}"`);
      return { item: created.toObject() };
    }
  );

  app.put(
    '/api/v1/guilds/:guildId/messages/:id',
    { preHandler: [requireGuildRbac(discordClient, 'message-builder', 'edit')] },
    async (req, reply) => {
      const { guildId, id } = req.params as { guildId: string; id: string };
      const body = sanitizeDocBody(req, reply);
      if (!body) return;
      const problem = checkName(body, false) ?? checkChannel(req, body, false);
      if (problem) return badRequest(reply, 'VALIDATION_ERROR', problem);
      const updated = await SavedMessageModel.findOneAndUpdate(
        { _id: id, guildId },
        { $set: { ...body, hasUnpublishedChanges: true } },
        { returnDocument: 'after' }
      ).lean();
      if (!updated) return reply.code(404).send({ error: 'NOT_FOUND' });
      return { item: updated };
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/messages/:id/publish',
    { preHandler: [requireGuildRbac(discordClient, 'message-builder', 'edit')] },
    async (req, reply) => {
      const { guildId, id } = req.params as { guildId: string; id: string };
      const doc = await SavedMessageModel.findOne({ _id: id, guildId });
      if (!doc) return reply.code(404).send({ error: 'NOT_FOUND' });

      const guild = discordClient.guilds.cache.get(guildId)!;
      const ch = await guild.channels.fetch(doc.channelId).catch(() => null);
      if (!ch || !ch.isTextBased() || ch.isDMBased() || ch.guildId !== guildId) {
        return reply.code(400).send({ error: 'INVALID_CHANNEL' });
      }
      const payload = { ...(doc.payload as MessagePayload), allowMentions: Boolean(doc.allowMentions) };
      const rendered = await renderMessagePayload(payload, {
        scope: 'message_builder',
        guild: { id: guild.id, name: guild.name, memberCount: guild.memberCount },
      });

      if (doc.publishedMessageId && doc.publishedChannelId === doc.channelId) {
        const existing = await (ch as TextChannel).messages.fetch(doc.publishedMessageId).catch(() => null);
        if (existing) {
          await existing.edit(rendered as never);
          doc.hasUnpublishedChanges = false;
          await doc.save();
          await log(req, `Updated published message "${doc.name}"`);
          return { ok: true, messageId: existing.id, edited: true };
        }
      }

      const sent = await (ch as TextChannel).send(rendered);
      doc.publishedChannelId = doc.channelId;
      doc.publishedMessageId = sent.id;
      doc.hasUnpublishedChanges = false;
      await doc.save();
      await log(req, `Published message "${doc.name}"`);
      return { ok: true, messageId: sent.id, edited: false };
    }
  );

  app.delete(
    '/api/v1/guilds/:guildId/messages/:id',
    { preHandler: [requireGuildRbac(discordClient, 'message-builder', 'delete')] },
    async (req) => {
      const { guildId, id } = req.params as { guildId: string; id: string };
      const res = await SavedMessageModel.deleteOne({ _id: id, guildId });
      if (res.deletedCount) await log(req, 'Deleted a saved message');
      return { ok: true };
    }
  );

  // 6. Recurring Reminders CRUD
  app.get(
    '/api/v1/guilds/:guildId/reminders',
    { preHandler: [requireGuildRbac(discordClient, 'recurring-reminders', 'view')] },
    async (req) => ({
      items: await RecurringReminderModel.find({ guildId: (req.params as { guildId: string }).guildId }).lean(),
    })
  );

  app.post(
    '/api/v1/guilds/:guildId/reminders',
    { preHandler: [requireGuildRbac(discordClient, 'recurring-reminders', 'create')] },
    async (req, reply) => {
      const { guildId } = req.params as { guildId: string };
      const body = sanitizeDocBody(req, reply);
      if (!body) return;
      const problem = checkName(body, true) ?? checkChannel(req, body, true) ?? checkReminderFields(body);
      if (problem) return badRequest(reply, 'VALIDATION_ERROR', problem);
      delete body.nextRunAt;
      const intervalValue = Number(body.intervalValue || 1);
      const intervalUnit = (body.intervalUnit as RecurringIntervalUnit) || 'hours';
      const daysOfWeek = (body.daysOfWeek as number[]) || [0, 1, 2, 3, 4, 5, 6];
      const nextRunAt = computeNextRecurringRun(new Date(), intervalValue, intervalUnit, daysOfWeek);
      const created = await RecurringReminderModel.create({
        ...body,
        intervalValue,
        intervalUnit,
        daysOfWeek,
        guildId,
        nextRunAt,
      });
      await log(req, `Created recurring reminder "${String(body.name)}"`);
      return { item: created.toObject() };
    }
  );

  app.put(
    '/api/v1/guilds/:guildId/reminders/:id',
    { preHandler: [requireGuildRbac(discordClient, 'recurring-reminders', 'edit')] },
    async (req, reply) => {
      const { guildId, id } = req.params as { guildId: string; id: string };
      const body = sanitizeDocBody(req, reply);
      if (!body) return;
      const problem = checkName(body, false) ?? checkChannel(req, body, false) ?? checkReminderFields(body);
      if (problem) return badRequest(reply, 'VALIDATION_ERROR', problem);
      delete body.nextRunAt;

      const scheduleChanged =
        body.intervalValue !== undefined || body.intervalUnit !== undefined || body.daysOfWeek !== undefined;
      const setPayload: Record<string, unknown> = { ...body };
      if (scheduleChanged) {
        const current = await RecurringReminderModel.findOne({ _id: id, guildId }).lean<{
          intervalValue: number;
          intervalUnit: RecurringIntervalUnit;
          daysOfWeek: number[];
        } | null>();
        if (!current) return reply.code(404).send({ error: 'NOT_FOUND' });
        setPayload.nextRunAt = computeNextRecurringRun(
          new Date(),
          Number(body.intervalValue ?? current.intervalValue),
          (body.intervalUnit as RecurringIntervalUnit) ?? current.intervalUnit,
          (body.daysOfWeek as number[]) ?? current.daysOfWeek
        );
      }

      const updated = await RecurringReminderModel.findOneAndUpdate(
        { _id: id, guildId },
        { $set: setPayload },
        { returnDocument: 'after' }
      ).lean();
      if (!updated) return reply.code(404).send({ error: 'NOT_FOUND' });
      await log(req, 'Edited a recurring reminder');
      return { item: updated };
    }
  );

  app.delete(
    '/api/v1/guilds/:guildId/reminders/:id',
    { preHandler: [requireGuildRbac(discordClient, 'recurring-reminders', 'delete')] },
    async (req) => {
      const { guildId, id } = req.params as { guildId: string; id: string };
      const res = await RecurringReminderModel.deleteOne({ _id: id, guildId });
      if (res.deletedCount) await log(req, 'Deleted a recurring reminder');
      return { ok: true };
    }
  );

  // 7. Moderation Cases & Notes
  app.get(
    '/api/v1/guilds/:guildId/cases',
    { preHandler: [requireGuildRbac(discordClient, 'moderation', 'view')] },
    async (req) => {
      const { guildId } = req.params as { guildId: string };
      const { userId } = req.query as { userId?: string };
      const filter: Record<string, unknown> = { guildId };
      const targetId = isSnowflake(userId) ? userId : undefined;
      if (targetId) filter.targetId = targetId;
      const [cases, notes] = await Promise.all([
        ModCaseModel.find(filter).sort({ caseNumber: -1 }).limit(100).lean(),
        targetId ? MemberNoteModel.find({ guildId, targetId }).sort({ createdAt: -1 }).lean() : Promise.resolve([]),
      ]);
      return { cases, notes };
    }
  );

  app.patch(
    '/api/v1/guilds/:guildId/cases/:caseNum',
    { preHandler: [requireGuildRbac(discordClient, 'moderation', 'edit')] },
    async (req, reply) => {
      const { guildId, caseNum } = req.params as { guildId: string; caseNum: string };
      const num = Number(caseNum);
      const { reason } = (req.body ?? {}) as { reason?: unknown };
      if (!Number.isInteger(num) || num < 1)
        return badRequest(reply, 'INVALID_CASE', 'Case number must be a positive whole number.');
      if (typeof reason !== 'string' || !reason.trim() || reason.length > 1024) {
        return badRequest(reply, 'VALIDATION_ERROR', 'Reason must be 1-1024 characters.');
      }
      const item = await editModCaseReason(guildId, num, reason.trim());
      if (!item) return reply.code(404).send({ error: 'NOT_FOUND' });
      await log(req, `Edited reason of case #${num}`, true);
      return { item };
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/cases/:caseNum/void',
    { preHandler: [requireGuildRbac(discordClient, 'moderation', 'delete')] },
    async (req, reply) => {
      const { guildId, caseNum } = req.params as { guildId: string; caseNum: string };
      const num = Number(caseNum);
      if (!Number.isInteger(num) || num < 1)
        return badRequest(reply, 'INVALID_CASE', 'Case number must be a positive whole number.');
      const item = await voidModCase(guildId, num, req.authUser!.userId);
      if (!item) return reply.code(404).send({ error: 'NOT_FOUND' });
      await log(req, `Voided case #${num}`, true);
      return { item };
    }
  );

  // 8. Suggestions Kanban Board + Columns
  app.get(
    '/api/v1/guilds/:guildId/suggestions/board',
    { preHandler: [requireGuildRbac(discordClient, 'suggestions', 'view')] },
    async (req) => {
      const { guildId } = req.params as { guildId: string };
      let columns = await SuggestionColumnModel.find({ guildId }).sort({ order: 1 }).lean();
      if (columns.length === 0) {
        const inserted = await SuggestionColumnModel.insertMany(
          DEFAULT_COLUMNS.map((name, order) => ({ guildId, name: tr(req.guildConfig!, name), order }))
        );
        columns = inserted.map((d) => d.toObject());
      }
      const suggestions = await SuggestionModel.find({ guildId }).sort({ order: 1, suggestionNumber: -1 }).lean();
      return { columns, suggestions };
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/suggestions/columns',
    { preHandler: [requireGuildRbac(discordClient, 'suggestions', 'create')] },
    async (req, reply) => {
      const { guildId } = req.params as { guildId: string };
      const { name } = (req.body ?? {}) as { name?: unknown };
      if (typeof name !== 'string' || !name.trim() || name.length > 50) {
        return badRequest(reply, 'VALIDATION_ERROR', 'Column name must be 1-50 characters.');
      }
      const count = await SuggestionColumnModel.countDocuments({ guildId });
      if (count >= 20) return badRequest(reply, 'TOO_MANY_COLUMNS', 'A board can have at most 20 columns.');
      const created = await SuggestionColumnModel.create({
        guildId,
        name: name.trim(),
        order: count,
      });
      return { column: created.toObject() };
    }
  );

  app.delete(
    '/api/v1/guilds/:guildId/suggestions/columns/:colId',
    { preHandler: [requireGuildRbac(discordClient, 'suggestions', 'delete')] },
    async (req) => {
      const { guildId, colId } = req.params as { guildId: string; colId: string };
      await SuggestionColumnModel.deleteOne({ _id: colId, guildId });
      // Cards in a deleted column fall back to "no column" instead of pointing at nothing.
      await SuggestionModel.updateMany({ guildId, columnId: colId }, { $set: { columnId: null } });
      return { ok: true };
    }
  );

  app.patch(
    '/api/v1/guilds/:guildId/suggestions/:id/move',
    { preHandler: [requireGuildRbac(discordClient, 'suggestions', 'edit')] },
    async (req, reply) => {
      const { guildId, id } = req.params as { guildId: string; id: string };
      const { columnId, order, status } = (req.body ?? {}) as { columnId?: unknown; order?: unknown; status?: unknown };
      if (columnId !== null && columnId !== undefined) {
        if (typeof columnId !== 'string')
          return badRequest(reply, 'VALIDATION_ERROR', 'columnId must be a string or null.');
        const exists = await SuggestionColumnModel.exists({ _id: columnId, guildId });
        if (!exists) return badRequest(reply, 'INVALID_COLUMN', 'That column does not exist on this board.');
      }
      const setPayload: Record<string, unknown> = {};
      if (columnId !== undefined) setPayload.columnId = columnId;
      if (order !== undefined) {
        if (typeof order !== 'number' || !Number.isFinite(order))
          return badRequest(reply, 'VALIDATION_ERROR', 'order must be a number.');
        setPayload.order = order;
      }
      if (status !== undefined) {
        if (typeof status !== 'string' || !status.trim() || status.length > 50) {
          return badRequest(reply, 'VALIDATION_ERROR', 'status must be 1-50 characters.');
        }
        setPayload.status = status.trim();
      }
      const updated = await SuggestionModel.findOneAndUpdate(
        { _id: id, guildId },
        { $set: setPayload },
        { returnDocument: 'after' }
      ).lean();
      if (!updated) return reply.code(404).send({ error: 'NOT_FOUND' });
      return { suggestion: updated };
    }
  );

  // 9. Roblox Exclusions & Global Account Linking
  app.get(
    '/api/v1/guilds/:guildId/roblox/exclusions',
    { preHandler: [requireGuildRbac(discordClient, 'roblox', 'view')] },
    async (req) => ({
      exclusions: await RobloxExclusionModel.find({ guildId: (req.params as { guildId: string }).guildId }).lean(),
    })
  );

  app.post(
    '/api/v1/guilds/:guildId/roblox/exclusions',
    { preHandler: [requireGuildRbac(discordClient, 'roblox', 'create')] },
    async (req, reply) => {
      const { guildId } = req.params as { guildId: string };
      const { robloxUserId, robloxUsername, reason } = (req.body ?? {}) as {
        robloxUserId?: unknown;
        robloxUsername?: unknown;
        reason?: unknown;
      };
      if (typeof robloxUserId !== 'number' || !Number.isSafeInteger(robloxUserId) || robloxUserId <= 0) {
        return badRequest(reply, 'VALIDATION_ERROR', 'robloxUserId must be a positive number.');
      }
      if (typeof robloxUsername !== 'string' || !robloxUsername.trim() || robloxUsername.length > 50) {
        return badRequest(reply, 'VALIDATION_ERROR', 'robloxUsername must be 1-50 characters.');
      }
      const cleanReason = typeof reason === 'string' ? reason.slice(0, 500) : '';
      const doc = await RobloxExclusionModel.findOneAndUpdate(
        { guildId, robloxUserId },
        { guildId, robloxUserId, robloxUsername: robloxUsername.trim(), reason: cleanReason },
        { upsert: true, returnDocument: 'after' }
      ).lean();
      await log(req, `Excluded Roblox user ${robloxUsername.trim()} (${robloxUserId})`);
      return { exclusion: doc };
    }
  );

  app.delete(
    '/api/v1/guilds/:guildId/roblox/exclusions/:id',
    { preHandler: [requireGuildRbac(discordClient, 'roblox', 'delete')] },
    async (req) => {
      const { guildId, id } = req.params as { guildId: string; id: string };
      await RobloxExclusionModel.deleteOne({ _id: id, guildId });
      return { ok: true };
    }
  );

  app.get('/api/v1/roblox/account', { preHandler: [requireAuth] }, async (req) => {
    const link = await RobloxLinkModel.findOne({ discordUserId: req.authUser!.userId }).lean();
    return { link, pendingCode: getPendingVerification(req.authUser!.userId)?.code ?? null };
  });

  app.post(
    '/api/v1/guilds/:guildId/roblox/prompt',
    { preHandler: [requireGuildRbac(discordClient, 'roblox', 'edit')] },
    async (req, reply) => {
      const { guildId } = req.params as { guildId: string };
      const guild = discordClient.guilds.cache.get(guildId)!;
      const cfg = req.guildConfig!.roblox;
      const channel = cfg.verificationChannelId
        ? await guild.channels.fetch(cfg.verificationChannelId).catch(() => null)
        : null;
      if (!channel?.isTextBased() || channel.isDMBased()) {
        return badRequest(reply, 'INVALID_CHANNEL', 'Pick and save a prompt channel first.');
      }
      try {
        await postRobloxPrompt(guild, channel, req.guildConfig!);
      } catch {
        return badRequest(reply, 'CANNOT_POST', "NightBot can't post in that channel. Check its permissions there.");
      }
      await log(req, 'Posted the Roblox verification message');
      return { ok: true };
    }
  );

  app.get('/api/v1/roblox/search', { preHandler: [requireAuth, verifyLimiter] }, async (req) => {
    const { q } = req.query as { q?: string };
    return { results: typeof q === 'string' && q.trim() ? await searchRobloxUsers(q.trim().slice(0, 50)) : [] };
  });

  app.post('/api/v1/roblox/verify/start', { preHandler: [requireAuth, verifyLimiter] }, async (req, reply) => {
    const { username } = (req.body ?? {}) as { username?: unknown };
    if (typeof username !== 'string' || !username.trim() || username.length > 50) {
      return reply.code(400).send({ error: 'MISSING_USERNAME' });
    }
    const started = await startVerification(req.authUser!.userId, username);
    if (!started.ok) {
      return started.error === 'NOT_FOUND'
        ? reply.code(404).send({ error: 'ROBLOX_USER_NOT_FOUND' })
        : reply.code(503).send({ error: 'TRY_AGAIN_LATER' });
    }
    return { code: started.code, profile: started.profile, expiresInSec: VERIFICATION_TTL_MS / 1000 };
  });

  app.post('/api/v1/roblox/verify/confirm', { preHandler: [requireAuth, verifyLimiter] }, async (req, reply) => {
    const userId = req.authUser!.userId;
    const result = await confirmVerification(userId);
    if (!result.ok) {
      return result.error === 'CODE_NOT_FOUND'
        ? reply.code(400).send({ error: 'CODE_NOT_FOUND_IN_BIO', code: result.code })
        : reply.code(400).send({ error: 'NO_PENDING_VERIFICATION' });
    }
    // Discord and Roblox can be slow; the page should not wait for every shared server.
    void syncMemberEverywhere(discordClient, userId).catch((err) =>
      console.error('[NightBot] Roblox sync after website verification failed:', err)
    );
    return { link: result.link };
  });

  app.delete('/api/v1/roblox/account', { preHandler: [requireAuth] }, async (req) => {
    await RobloxLinkModel.deleteOne({ discordUserId: req.authUser!.userId });
    cancelVerification(req.authUser!.userId);
    return { ok: true };
  });
}
