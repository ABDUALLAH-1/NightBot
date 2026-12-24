import type { Client, Guild, TextChannel } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { BanAppealModel } from '../../db/models/Community.js';
import { GuildConfigModel, type GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { ModCaseModel } from '../../db/models/Moderation.js';
import { UserSessionModel } from '../../db/models/System.js';
import { buildNightEmbed } from '../../bot/commands/helpers.js';
import { loadEnv } from '../../config/env.js';
import { tr } from '../../i18n/index.js';
import { appealAppearance } from '../../services/appealPage.js';
import { decryptToken } from '../../services/tokenCrypto.js';
import { recordUsageLog } from '../../services/usageLogService.js';
import { requireGuildRbac, resolveOptionalAuthUser } from '../middleware/auth.js';
import { createRateLimiter } from '../rateLimit.js';
import { sanitizeAnswers } from './forms.js';
import { checkAppealEligibility } from './portalHelpers.js';

/**
 * Eligibility for a banned user, used by both the portal page and the submit endpoint so the
 * temp-ban rules are enforced identically in both places.
 */
async function computeEligibility(guild: Guild, cfg: GuildConfigDoc, userId: string, banReason: string) {
  const latestBanCase = await ModCaseModel.findOne({
    guildId: guild.id,
    targetId: userId,
    action: 'ban',
    voided: false,
  })
    .sort({ caseNumber: -1 })
    .lean<{ durationMs?: number | null } | null>();
  const prevAppeals = await BanAppealModel.find({ guildId: guild.id, userId })
    .select('createdAt status')
    .lean<Array<{ createdAt: Date; status?: string }>>();
  const isTemp = Boolean(latestBanCase?.durationMs);
  const banDays = latestBanCase?.durationMs ? latestBanCase.durationMs / 86_400_000 : null;
  return checkAppealEligibility({
    banReason,
    bannedReasonSnippets: cfg.banAppeal.bannedReasonSnippets ?? [],
    isTemporaryBan: isTemp,
    allowTempAppeals: cfg.banAppeal.allowTempAppeals,
    banDurationDays: banDays,
    minTempBanDays: cfg.banAppeal.minTempBanDays,
    allowMultipleAppeals: cfg.banAppeal.allowMultipleAppeals,
    cooldownDays: cfg.banAppeal.appealCooldownDays,
    previousAppeals: prevAppeals,
  });
}

/** Re-adds an unbanned user with their stored OAuth token (needs the guilds.join scope). */
async function tryAutoRejoin(guild: Guild, userId: string): Promise<boolean> {
  const session = await UserSessionModel.findOne({
    userId,
    scopes: 'guilds.join',
    expiresAt: { $gt: new Date() },
  })
    .sort({ updatedAt: -1 })
    .lean<{ _id: string; accessToken: string } | null>();
  const accessToken = session && decryptToken(session.accessToken, session._id);
  if (!accessToken) return false;
  const added = await guild.members.add(userId, { accessToken }).catch(() => null);
  return Boolean(added);
}

export async function registerAppealRoutes(app: FastifyInstance, discordClient: Client) {
  const env = loadEnv();
  const submitLimiter = createRateLimiter('appeal-submit', 5, 60_000);

  app.get(
    '/api/v1/guilds/:guildId/appeals',
    { preHandler: [requireGuildRbac(discordClient, 'ban-appeal', 'view')] },
    async (req) => {
      const { guildId } = req.params as { guildId: string };
      return {
        appeals: await BanAppealModel.find({ guildId }).sort({ createdAt: -1 }).lean(),
      };
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/appeals/:appealId/review',
    { preHandler: [requireGuildRbac(discordClient, 'ban-appeal', 'edit')] },
    async (req, reply) => {
      const { guildId, appealId } = req.params as { guildId: string; appealId: string };
      const { decision, comment } = (req.body ?? {}) as { decision?: unknown; comment?: unknown };
      if (decision !== 'accepted' && decision !== 'denied') {
        return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'decision must be "accepted" or "denied".' });
      }
      const cleanComment = typeof comment === 'string' ? comment.slice(0, 1000) : '';

      const appeal = await BanAppealModel.findOne({ _id: appealId, guildId });
      if (!appeal) return reply.code(404).send({ error: 'APPEAL_NOT_FOUND' });
      if (appeal.status !== 'pending') {
        return reply
          .code(409)
          .send({ error: 'ALREADY_REVIEWED', message: `This appeal was already ${appeal.status}.` });
      }

      appeal.status = decision;
      appeal.reviewedBy = req.authUser!.userId;
      appeal.reviewerTag = req.authUser!.username;
      appeal.reviewComment = cleanComment;
      appeal.reviewedAt = new Date();
      await appeal.save();

      const guild = discordClient.guilds.cache.get(guildId);
      let rejoined = false;
      if (guild && decision === 'accepted') {
        await guild.members.unban(appeal.userId, `Ban appeal accepted by ${req.authUser!.username}`).catch(() => null);
        if (appeal.autoRejoin) rejoined = await tryAutoRejoin(guild, appeal.userId);
      }

      if (guild && appeal.dmOnReview) {
        const user = await discordClient.users.fetch(appeal.userId).catch(() => null);
        if (user) {
          await user
            .send(
              [
                tr(req.guildConfig!, 'Your ban appeal for **{server}** has been **{decision}**.', {
                  server: guild.name,
                  decision: tr(req.guildConfig!, decision),
                }),
                cleanComment && tr(req.guildConfig!, '**Staff Comment:** {comment}', { comment: cleanComment }),
                rejoined && tr(req.guildConfig!, 'You have been added back to the server.'),
              ]
                .filter(Boolean)
                .join('\n')
            )
            .catch(() => null);
        }
      }

      await recordUsageLog({
        guildId,
        kind: 'dashboard',
        actorId: req.authUser!.userId,
        actorTag: req.authUser!.username,
        summary: `${decision === 'accepted' ? 'Accepted' : 'Denied'} ban appeal from ${appeal.userTag || appeal.userId}`,
        dangerous: decision === 'accepted',
      });

      return { appeal: appeal.toObject(), rejoined };
    }
  );

  // Public Ban Appeal Portal (supports guildId or vanitySlug)
  async function resolveAppealGuildConfig(guildOrVanity: string): Promise<GuildConfigDoc | null> {
    if (typeof guildOrVanity !== 'string' || guildOrVanity.length > 64) return null;
    if (/^\d{17,21}$/.test(guildOrVanity)) {
      const byId = await GuildConfigModel.findById(guildOrVanity).lean<GuildConfigDoc | null>();
      if (byId) return byId;
    }
    return GuildConfigModel.findOne({
      'banAppeal.vanitySlug': guildOrVanity.toLowerCase(),
    }).lean<GuildConfigDoc | null>();
  }

  app.get('/api/v1/portal/appeals/:guildOrVanity', async (req, reply) => {
    const { guildOrVanity } = req.params as { guildOrVanity: string };
    const cfg = await resolveAppealGuildConfig(guildOrVanity);
    if (!cfg || !cfg.enabledPlugins?.['ban-appeal'] || !cfg.banAppeal.enabled) {
      return reply.code(404).send({ error: 'APPEAL_PORTAL_DISABLED' });
    }

    const guild = discordClient.guilds.cache.get(cfg._id);
    if (!guild) return reply.code(404).send({ error: 'GUILD_UNAVAILABLE' });

    const user = await resolveOptionalAuthUser(req);
    let eligibility:
      ReturnType<typeof checkAppealEligibility> | { eligible: boolean; reasonCode: string; message: string } | null =
      null;
    let banReason = '';

    if (user) {
      const ban = await guild.bans.fetch(user.userId).catch(() => null);
      if (!ban) {
        eligibility = {
          eligible: false,
          reasonCode: 'NOT_BANNED',
          message: 'You are not currently banned from this server.',
        };
      } else {
        banReason = ban.reason ?? '';
        eligibility = await computeEligibility(guild, cfg, user.userId, banReason);
      }
    }

    return {
      guild: {
        id: guild.id,
        name: guild.name,
        iconUrl: guild.iconURL({ size: 128 }),
      },
      config: {
        appearance: await appealAppearance(guild, cfg.banAppeal),
        questions: cfg.banAppeal.questions,
      },
      viewer: user ? { userId: user.userId, username: user.username, globalName: user.globalName } : null,
      eligibility,
      banReason,
      hasGuildsJoinScope: Boolean(user?.scopes.includes('guilds.join')),
      publicUrl: env.publicUrl,
    };
  });

  app.post('/api/v1/portal/appeals/:guildOrVanity/submit', { preHandler: [submitLimiter] }, async (req, reply) => {
    const { guildOrVanity } = req.params as { guildOrVanity: string };
    const cfg = await resolveAppealGuildConfig(guildOrVanity);
    if (!cfg || !cfg.enabledPlugins?.['ban-appeal'] || !cfg.banAppeal.enabled) {
      return reply.code(404).send({ error: 'APPEAL_PORTAL_DISABLED' });
    }
    const user = await resolveOptionalAuthUser(req);
    if (!user) return reply.code(401).send({ error: 'LOGIN_REQUIRED' });

    const guild = discordClient.guilds.cache.get(cfg._id);
    if (!guild) return reply.code(404).send({ error: 'GUILD_UNAVAILABLE' });

    const ban = await guild.bans.fetch(user.userId).catch(() => null);
    if (!ban) return reply.code(400).send({ error: 'NOT_BANNED' });

    const elig = await computeEligibility(guild, cfg, user.userId, ban.reason ?? '');
    if (!elig.eligible) return reply.code(403).send({ error: elig.reasonCode, message: elig.message });

    const body = (req.body ?? {}) as { answers?: unknown; dmOnReview?: unknown; autoRejoin?: unknown };
    const checked = sanitizeAnswers(
      (cfg.banAppeal.questions ?? []) as unknown as Parameters<typeof sanitizeAnswers>[0],
      body.answers
    );
    if ('error' in checked) return reply.code(400).send(checked);

    const appeal = await BanAppealModel.create({
      guildId: guild.id,
      userId: user.userId,
      userTag: user.username,
      banReasonSnapshot: ban.reason ?? '',
      answers: checked.answers,
      dmOnReview: body.dmOnReview !== false,
      autoRejoin: body.autoRejoin === true && user.scopes.includes('guilds.join'),
      status: 'pending',
    });

    if (cfg.banAppeal.logChannelId) {
      const ch = await guild.channels.fetch(cfg.banAppeal.logChannelId).catch(() => null);
      if (ch && ch.isTextBased() && !ch.isDMBased() && ch.guildId === guild.id) {
        const alertRoles = cfg.banAppeal.alertRoles ?? [];
        const sent = await (ch as TextChannel)
          .send({
            content: alertRoles.map((r) => `<@&${r}>`).join(' ') || undefined,
            allowedMentions: { roles: alertRoles },
            embeds: [
              buildNightEmbed(
                tr(cfg, 'New Ban Appeal Submitted'),
                tr(
                  cfg,
                  '**User:** <@{user}> ({username})\n**Ban Reason:** {reason}\nReview it on the dashboard under Ban Appeal.',
                  {
                    user: user.userId,
                    username: user.username,
                    reason: ban.reason || tr(cfg, 'None'),
                  }
                )
              ),
            ],
          })
          .catch(() => null);
        if (sent) {
          appeal.logMessageId = sent.id;
          await appeal.save();
        }
      }
    }

    return { ok: true, appealId: appeal._id };
  });
}
