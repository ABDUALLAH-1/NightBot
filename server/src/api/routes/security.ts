import type { Client } from 'discord.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { AntiNukeConfigSchema } from '@nightbot/shared';
import { postHoneypotNotice } from '../../bot/plugins/honeypot.js';
import { needsJoinVerification, passJoinVerification, postJoinPrompt } from '../../bot/plugins/joinVerification.js';
import { loadEnv } from '../../config/env.js';
import { QuarantineModel, type QuarantineDoc } from '../../db/models/Security.js';
import { languageOf } from '../../i18n/index.js';
import { getGuildConfig, updateGuildConfig } from '../../services/guildConfigCache.js';
import { releaseMember, type ReleaseResult } from '../../services/quarantineService.js';
import { securityHealth } from '../../services/securityHealth.js';
import {
  createBackup,
  getRestoreJob,
  listBackups,
  previewRestore,
  readBackup,
  startRestore,
} from '../../services/serverBackup.js';
import { ServerBackupModel } from '../../db/models/Security.js';
import { checkTurnstile, isTurnstileReady } from '../../services/turnstile.js';
import { recordUsageLog } from '../../services/usageLogService.js';
import { readVerificationToken } from '../../services/verificationLink.js';
import { requireGuildRbac } from '../middleware/auth.js';
import { createRateLimiter } from '../rateLimit.js';

function badRequest(reply: FastifyReply, error: string, message: string) {
  return reply.code(400).send({ error, message });
}

/** Refuses everyone but the owner of the Discord server, also administrators. */
async function requireOwner(req: FastifyRequest, reply: FastifyReply) {
  if (req.guildActor?.isOwner) return;
  return reply
    .code(403)
    .send({ error: 'OWNER_REQUIRED', message: 'Only the owner of the Discord server can do this.' });
}

function log(req: FastifyRequest, summary: string, dangerous = true) {
  return recordUsageLog({
    guildId: (req.params as { guildId: string }).guildId,
    kind: 'dashboard',
    actorId: req.authUser!.userId,
    actorTag: req.authUser!.username,
    summary,
    dangerous,
  });
}

function releaseProblem(result: Extract<ReleaseResult, { ok: false }>): { error: string; message: string } {
  switch (result.error) {
    case 'not_quarantined':
      return { error: 'NOT_QUARANTINED', message: 'This member is not in quarantine any more.' };
    case 'owner_only':
      return {
        error: 'OWNER_REQUIRED',
        message: 'Anti-nuke stopped this member, so only the owner of the Discord server can release them.',
      };
    case 'self':
      return { error: 'NOT_YOURSELF', message: 'You cannot release yourself.' };
    case 'role':
      return {
        error: 'ROLE_TOO_HIGH',
        message: `They had the role "${result.roleName}", which you cannot give. Ask someone with a higher role.`,
      };
    case 'refused':
      return {
        error: 'BOT_ROLE_TOO_LOW',
        message: 'Discord refused. Move the NightBot role above theirs and check its permissions.',
      };
  }
}

export async function registerSecurityRoutes(app: FastifyInstance, discordClient: Client) {
  const guard = (page: Parameters<typeof requireGuildRbac>[1], action: Parameters<typeof requireGuildRbac>[2]) =>
    requireGuildRbac(discordClient, page, action);

  // ---- Security ----
  app.get('/api/v1/guilds/:guildId/security', { preHandler: [guard('security', 'view')] }, async (req) => {
    const { guild, isOwner } = req.guildActor!;
    const held = await QuarantineModel.find({ guildId: guild.id, active: true })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean<QuarantineDoc[]>();
    return {
      isOwner,
      antiNuke: req.guildConfig!.antiNuke,
      health: securityHealth(guild),
      quarantined: held.map((q) => ({
        userId: q.userId,
        username: guild.members.cache.get(q.userId)?.user.username ?? null,
        reason: q.reason,
        byAntiNuke: q.source === 'antinuke',
        roleCount: q.roleIds.length,
        createdAt: q.createdAt,
      })),
    };
  });

  app.put(
    '/api/v1/guilds/:guildId/security/anti-nuke',
    { preHandler: [guard('security', 'edit'), requireOwner] },
    async (req, reply) => {
      const parsed = AntiNukeConfigSchema.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      const updated = await updateGuildConfig(req.guildActor!.guild.id, { $set: { antiNuke: parsed.data } });
      await log(req, 'Updated the anti-nuke settings');
      return { antiNuke: updated.antiNuke };
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/security/quarantine/:userId/release',
    { preHandler: [guard('security', 'edit')] },
    async (req, reply) => {
      const { userId } = req.params as { userId: string };
      const { guild, member, isOwner, isAdminOrManageGuild } = req.guildActor!;
      const result = await releaseMember({
        guild,
        cfg: req.guildConfig!,
        userId,
        actor: {
          id: req.authUser!.userId,
          isOwner,
          isAdmin: isAdminOrManageGuild,
          highestPosition: member?.roles.highest.position ?? 0,
        },
      });
      if (!result.ok) {
        return reply.code(result.error === 'not_quarantined' ? 404 : 403).send(releaseProblem(result));
      }
      await log(req, `Released a member from quarantine (Case #${result.caseNumber})`);
      return { ok: true };
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/security/honeypot-notice',
    { preHandler: [guard('security', 'edit')] },
    async (req, reply) => {
      const cfg = req.guildConfig!;
      const { channelId } = cfg.security.honeypot;
      const channel = channelId ? await req.guildActor!.guild.channels.fetch(channelId).catch(() => null) : null;
      if (!channel?.isTextBased() || channel.isDMBased()) {
        return badRequest(reply, 'INVALID_CHANNEL', 'Pick and save a honeypot channel first.');
      }
      try {
        await postHoneypotNotice(channel, cfg);
      } catch {
        return badRequest(reply, 'CANNOT_POST', "NightBot can't post in that channel. Check its permissions there.");
      }
      return { ok: true };
    }
  );

  // ---- Join Verification ----
  app.get(
    '/api/v1/guilds/:guildId/join-verification',
    { preHandler: [guard('join-verification', 'view')] },
    async () => ({ websiteReady: isTurnstileReady() })
  );

  app.post(
    '/api/v1/guilds/:guildId/join-verification/prompt',
    { preHandler: [guard('join-verification', 'edit')] },
    async (req, reply) => {
      const cfg = req.guildConfig!;
      const { guild } = req.guildActor!;
      const { channelId, verifiedRoleId } = cfg.joinVerification;
      const channel = channelId ? await guild.channels.fetch(channelId).catch(() => null) : null;
      if (!channel?.isTextBased() || channel.isDMBased() || !guild.roles.cache.has(verifiedRoleId ?? '')) {
        return badRequest(reply, 'NOT_READY', 'Pick a channel and a role, then save, before posting.');
      }
      try {
        await postJoinPrompt(guild, channel, cfg);
      } catch {
        return badRequest(reply, 'CANNOT_POST', "NightBot can't post in that channel. Check its permissions there.");
      }
      await log(req, 'Posted the Join Verification message', false);
      return { ok: true };
    }
  );

  // Public: opened from a private link in Discord. The link itself says who it is for, so no login is needed.
  const checkLimiter = createRateLimiter('join-check', 20, 60_000);

  async function openLink(req: FastifyRequest, reply: FastifyReply) {
    const link = readVerificationToken((req.params as { token: string }).token);
    const guild = link ? discordClient.guilds.cache.get(link.guildId) : undefined;
    const member = link && guild ? await guild.members.fetch(link.userId).catch(() => null) : null;
    if (!link || !guild) {
      void reply.code(404).send({
        error: 'LINK_NOT_VALID',
        message: 'This link does not work any more. Go back to Discord and press the button again.',
      });
      return null;
    }
    if (!member) {
      void reply.code(404).send({
        error: 'NOT_IN_SERVER',
        message: 'You are not in this server any more. Join it again first.',
      });
      return null;
    }
    return { guild, member, cfg: await getGuildConfig(guild.id) };
  }

  app.get('/api/v1/portal/verify/:token', { preHandler: [checkLimiter] }, async (req, reply) => {
    const link = await openLink(req, reply);
    if (!link) return reply;
    const { guild, member, cfg } = link;
    return {
      guild: { name: guild.name, iconUrl: guild.iconURL({ size: 128 }) },
      username: member.user.username,
      language: languageOf(cfg),
      siteKey: loadEnv().turnstileSiteKey,
      passed: !needsJoinVerification(member, cfg),
    };
  });

  app.post('/api/v1/portal/verify/:token', { preHandler: [checkLimiter] }, async (req, reply) => {
    const link = await openLink(req, reply);
    if (!link) return reply;
    const check = await checkTurnstile((req.body as { captcha?: unknown } | null)?.captcha);
    if (check === 'failed') {
      return badRequest(reply, 'CHECK_FAILED', 'The check did not work. Please try again.');
    }
    if (check === 'unavailable') {
      return reply
        .code(503)
        .send({ error: 'CHECK_UNAVAILABLE', message: 'The check is not available right now. Try again in a minute.' });
    }
    const outcome = await passJoinVerification(link.member, link.cfg);
    if (outcome === 'cannot_give' || outcome === 'off') {
      return reply.code(409).send({
        error: 'CANNOT_GIVE_ROLE',
        message: 'NightBot could not let you in. Please tell the staff of the server.',
      });
    }
    return { ok: true };
  });

  // ---- Server Backup ----
  const copyLimiter = createRateLimiter('server-backup', 5, 60_000);
  const OBJECT_ID = /^[0-9a-f]{24}$/;

  app.get('/api/v1/guilds/:guildId/backups', { preHandler: [guard('server-backup', 'view')] }, async (req) => {
    const { guild, isOwner } = req.guildActor!;
    return { isOwner, backups: await listBackups(guild.id), job: getRestoreJob(guild.id) };
  });

  app.post(
    '/api/v1/guilds/:guildId/backups',
    { preHandler: [copyLimiter, guard('server-backup', 'create')] },
    async (req, reply) => {
      if (!req.guildConfig!.enabledPlugins?.['server-backup']) {
        return badRequest(reply, 'PLUGIN_OFF', 'Turn this plugin on first.');
      }
      const backup = await createBackup(req.guildActor!.guild, 'manual', req.authUser!.userId);
      await log(req, 'Made a server backup by hand', false);
      return { backup };
    }
  );

  async function findBackup(req: FastifyRequest, reply: FastifyReply) {
    const { guildId, backupId } = req.params as { guildId: string; backupId: string };
    const snapshot = OBJECT_ID.test(backupId) ? await readBackup(guildId, backupId) : null;
    if (!snapshot) void reply.code(404).send({ error: 'NOT_FOUND' });
    return snapshot;
  }

  app.get(
    '/api/v1/guilds/:guildId/backups/:backupId/preview',
    { preHandler: [guard('server-backup', 'view'), requireOwner] },
    async (req, reply) => {
      const snapshot = await findBackup(req, reply);
      return snapshot ? previewRestore(req.guildActor!.guild, snapshot) : reply;
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/backups/:backupId/restore',
    { preHandler: [guard('server-backup', 'edit'), requireOwner] },
    async (req, reply) => {
      const snapshot = await findBackup(req, reply);
      if (!snapshot) return reply;
      const withSettings = (req.body as { settings?: unknown } | null)?.settings === true;
      const job = await startRestore(req.guildActor!.guild, snapshot, withSettings);
      if (!job) return reply.code(409).send({ error: 'BUSY', message: 'A restore is already running.' });
      await log(req, 'Started restoring a server backup');
      return { job };
    }
  );

  app.delete(
    '/api/v1/guilds/:guildId/backups/:backupId',
    { preHandler: [guard('server-backup', 'delete'), requireOwner] },
    async (req, reply) => {
      const { guildId, backupId } = req.params as { guildId: string; backupId: string };
      if (!OBJECT_ID.test(backupId)) return reply.code(404).send({ error: 'NOT_FOUND' });
      const { deletedCount } = await ServerBackupModel.deleteOne({ _id: backupId, guildId });
      if (deletedCount) await log(req, 'Deleted a server backup');
      return { ok: true };
    }
  );
}
