import { CARD_SIZE, ImageCardStyleSchema, levelProgress, WelcomeCardSchema } from '@nightbot/shared';
import type { Client } from 'discord.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { CardBackgroundModel } from '../../db/models/Levels.js';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { languageOf, tr } from '../../i18n/index.js';
import { drawableName } from '../../services/cardText.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { cleanBackground, renderLevelCard, renderWelcomeCard } from '../../services/imageCard.js';
import { topMembers } from '../../services/levelStore.js';
import { resolveVariables } from '../../services/variableEngine.js';
import { runGuildRbacCheck } from '../middleware/auth.js';
import { createRateLimiter } from '../rateLimit.js';
import { isSnowflake } from '../validation.js';

const MAX_BACKGROUNDS = 10;
const MAX_BACKGROUND_BYTES = 600 * 1024;
/** Uploaded, but the page is not saved yet. After this long nobody is still editing. */
const UNSAVED_MS = 3_600_000;
const PUBLIC_MEMBERS = 100;

const backgroundsInUse = (cfg: GuildConfigDoc): string[] =>
  [cfg.levels.card.backgroundId, ...cfg.welcome.messages.map((m) => m.card?.style.backgroundId)].filter(
    (id): id is string => Boolean(id)
  );

const cannotDraw = (reply: FastifyReply) =>
  reply.code(503).send({
    error: 'CARDS_UNAVAILABLE',
    message: 'NightBot cannot draw cards right now. It sends text instead until it can.',
  });

export async function registerLevelRoutes(app: FastifyInstance, discordClient: Client) {
  const cardLimiter = createRateLimiter('image-card', 60, 60_000);
  const publicLimiter = createRateLimiter('leaderboard', 30, 60_000);

  /** Cards belong to two pages; access to the one they are for is enough. */
  const cardPageGuard = (action: 'view' | 'edit') => (req: FastifyRequest, reply: FastifyReply) => {
    const page = (req.params as { page: string }).page === 'welcome' ? 'welcome' : 'levels';
    return runGuildRbacCheck(discordClient, req, reply, page, action);
  };

  app.post(
    '/api/v1/guilds/:guildId/cards/:page/preview',
    { preHandler: [cardLimiter, cardPageGuard('view')] },
    async (req, reply) => {
      const { guild, member } = req.guildActor!;
      const cfg = req.guildConfig!;
      const { username } = req.authUser!;
      const name = drawableName(member?.displayName ?? username, username);
      const base = {
        guildId: guild.id,
        cfg,
        name,
        avatarUrl: member?.displayAvatarURL({ extension: 'png', forceStatic: true, size: 256 }) ?? null,
      };

      let card: Buffer | null;
      if ((req.params as { page: string }).page === 'welcome') {
        const parsed = WelcomeCardSchema.safeParse(req.body);
        if (!parsed.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        const user = { id: member?.id ?? '0', username, globalName: name, nickname: name };
        const write = async (text: string) => {
          const { text: written } = await resolveVariables(text, {
            scope: 'welcome',
            guild: { id: guild.id, name: guild.name, memberCount: guild.memberCount },
            user,
          });
          return written.replaceAll(`<@${user.id}>`, name);
        };
        card = await renderWelcomeCard({
          ...base,
          style: parsed.data.style,
          title: await write(parsed.data.title),
          subtitle: await write(parsed.data.subtitle),
        });
      } else {
        const parsed = ImageCardStyleSchema.safeParse(req.body);
        if (!parsed.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
        card = await renderLevelCard({ ...base, style: parsed.data, rank: 3, ...levelProgress(5_200) });
      }
      return card ? { image: `data:image/png;base64,${card.toString('base64')}` } : cannotDraw(reply);
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/cards/:page/backgrounds',
    { preHandler: [cardLimiter, cardPageGuard('edit')] },
    async (req, reply) => {
      const guildId = req.guildActor!.guild.id;
      const image = (req.body as { image?: unknown } | null)?.image;
      const data = typeof image === 'string' ? Buffer.from(image, 'base64') : null;
      const clean = data && data.length <= MAX_BACKGROUND_BYTES ? await cleanBackground(data) : 'not_a_card_picture';
      if (clean === null) return cannotDraw(reply);
      if (clean === 'not_a_card_picture') {
        return reply.code(400).send({
          error: 'INVALID_PICTURE',
          message: `This picture cannot be used. It must be a JPEG of ${CARD_SIZE.WIDTH} x ${CARD_SIZE.HEIGHT} pixels.`,
        });
      }

      await CardBackgroundModel.deleteMany({
        guildId,
        _id: { $nin: backgroundsInUse(req.guildConfig!) },
        createdAt: { $lt: new Date(Date.now() - UNSAVED_MS) },
      });
      if ((await CardBackgroundModel.countDocuments({ guildId })) >= MAX_BACKGROUNDS) {
        return reply.code(400).send({
          error: 'TOO_MANY_PICTURES',
          message: 'There are too many pictures. Remove one from a card, save, and try again in an hour.',
        });
      }
      const saved = await CardBackgroundModel.create({ guildId, data: clean });
      return { id: String(saved._id) };
    }
  );

  // Public, but only while staff have it on. Says the same for "off" and "no such server".
  app.get('/api/v1/portal/leaderboard/:guildId', { preHandler: [publicLimiter] }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const guild = isSnowflake(guildId) ? discordClient.guilds.cache.get(guildId) : undefined;
    const cfg = guild ? await getGuildConfig(guild.id) : null;
    if (!guild || !cfg?.enabledPlugins?.levels || !cfg.levels.webLeaderboard) {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'This leaderboard does not exist or is not public.' });
    }
    const { members, total } = await topMembers(guild.id, 0, PUBLIC_MEMBERS);
    return {
      guild: { name: guild.name, iconUrl: guild.iconURL({ size: 128 }) },
      language: languageOf(cfg),
      total,
      members: members.map((m, i) => ({
        rank: i + 1,
        name: m.name || tr(cfg, 'Unknown'),
        avatarUrl: m.avatarUrl || null,
        xp: m.xp,
        ...levelProgress(m.xp),
      })),
    };
  });
}
