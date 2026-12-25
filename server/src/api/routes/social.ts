import { SOCIAL_PLATFORMS, SocialAlertsConfigSchema } from '@nightbot/shared';
import type { Client } from 'discord.js';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { tr } from '../../i18n/index.js';
import { hasFailed, platformReady } from '../../services/social/alerts.js';
import { findKickChannel } from '../../services/social/kick.js';
import { buildAlert } from '../../services/social/message.js';
import { findTwitchUser } from '../../services/social/twitch.js';
import { findChannel } from '../../services/social/youtube.js';
import { recordUsageLog } from '../../services/usageLogService.js';
import { requireGuildRbac } from '../middleware/auth.js';
import { createRateLimiter } from '../rateLimit.js';

const FIND = { youtube: findChannel, twitch: findTwitchUser, kick: findKickChannel } as const;
const AccountSchema = SocialAlertsConfigSchema.shape.accounts.element;

function badRequest(reply: FastifyReply, error: string, message: string) {
  return reply.code(400).send({ error, message });
}

export async function registerSocialRoutes(app: FastifyInstance, discordClient: Client) {
  // Each of these asks another service or posts in Discord.
  const limiter = createRateLimiter('social', 15, 60_000);
  const guard = (action: 'view' | 'edit') => requireGuildRbac(discordClient, 'social-alerts', action);

  app.get('/api/v1/guilds/:guildId/social-alerts', { preHandler: [guard('view')] }, async (req) => ({
    available: Object.fromEntries(SOCIAL_PLATFORMS.map((p) => [p, platformReady(p)])),
    failing: req.guildConfig!.socialAlerts.accounts.filter(hasFailed).map((a) => a.id),
  }));

  app.post(
    '/api/v1/guilds/:guildId/social-alerts/find',
    { preHandler: [limiter, guard('edit')] },
    async (req, reply) => {
      const { platform, input } = (req.body ?? {}) as { platform?: unknown; input?: unknown };
      const known = SOCIAL_PLATFORMS.find((p) => p === platform);
      if (!known || typeof input !== 'string' || input.length > 200) {
        return badRequest(reply, 'VALIDATION_ERROR', 'Type the name or the link of the account.');
      }
      if (!platformReady(known)) {
        return badRequest(reply, 'NOT_SET_UP', 'The keys for this service are missing in the .env file of the bot.');
      }
      try {
        const account = await FIND[known](input);
        if (!account) return badRequest(reply, 'NOT_FOUND', 'No account was found with this name.');
        return { account };
      } catch (err) {
        console.warn(`[NightBot] Could not look up a ${known} account:`, err instanceof Error ? err.message : err);
        return badRequest(reply, 'SERVICE_DOWN', 'The service did not answer. Try again in a few minutes.');
      }
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/social-alerts/test',
    { preHandler: [limiter, guard('edit')] },
    async (req, reply) => {
      const parsed = AccountSchema.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      const { guild } = req.guildActor!;
      const cfg = req.guildConfig!;
      const account = parsed.data;
      const channel = account.channelId ? await guild.channels.fetch(account.channelId).catch(() => null) : null;
      if (!channel?.isTextBased() || channel.isDMBased()) {
        return badRequest(reply, 'INVALID_CHANNEL', 'Pick a channel from this server.');
      }
      // A test never pings anyone.
      const body = await buildAlert(
        cfg,
        guild,
        { ...account, pingRoleId: null },
        {
          title: tr(cfg, 'This is a test alert'),
          url: account.url,
          category: '',
          ...(account.platform === 'youtube'
            ? {}
            : { stream: { thumbnailUrl: null, startedAt: new Date(), endedAt: null } }),
        }
      );
      try {
        await channel.send(body);
      } catch {
        return badRequest(reply, 'CANNOT_POST', "NightBot can't post in that channel. Check its permissions there.");
      }
      await recordUsageLog({
        guildId: guild.id,
        kind: 'dashboard',
        actorId: req.authUser!.userId,
        actorTag: req.authUser!.username,
        summary: 'Sent a test social alert',
        dangerous: false,
      });
      return { ok: true };
    }
  );
}
