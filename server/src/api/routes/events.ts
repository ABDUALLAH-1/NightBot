import { GiveawayInputSchema } from '@nightbot/shared';
import { PermissionFlagsBits, type Client, type Guild } from 'discord.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { GiveawayModel, type GiveawayDoc } from '../../db/models/Events.js';
import { nextBirthdays } from '../../services/birthdayService.js';
import {
  cancelGiveaway,
  endGiveaway,
  findGiveaway,
  rerollGiveaway,
  startGiveaway,
} from '../../services/giveawayService.js';
import { topInviters } from '../../services/inviteTracker.js';
import { recordUsageLog } from '../../services/usageLogService.js';
import { requireGuildRbac } from '../middleware/auth.js';
import { isSnowflake } from '../validation.js';

const PAGE_SIZE = 20;

function badRequest(reply: FastifyReply, error: string, message: string) {
  return reply.code(400).send({ error, message });
}

function log(req: FastifyRequest, summary: string) {
  return recordUsageLog({
    guildId: req.guildActor!.guild.id,
    kind: 'dashboard',
    actorId: req.authUser!.userId,
    actorTag: req.authUser!.username,
    summary,
    dangerous: false,
  });
}

const nameOf = (guild: Guild, userId: string) => guild.members.cache.get(userId)?.displayName ?? userId;

const present = (guild: Guild, g: GiveawayDoc) => ({
  _id: String(g._id),
  number: g.number,
  prize: g.prize,
  channelName: guild.channels.cache.get(g.channelId)?.name ?? null,
  url: g.messageId ? `https://discord.com/channels/${guild.id}/${g.channelId}/${g.messageId}` : null,
  winnerCount: g.winnerCount,
  entryCount: g.entryCount,
  status: g.status,
  endsAt: g.endsAt,
  endedAt: g.endedAt,
  winners: g.winnerIds.map((id) => ({ id, name: nameOf(guild, id) })),
});

export async function registerEventRoutes(app: FastifyInstance, discordClient: Client) {
  const guard = (page: Parameters<typeof requireGuildRbac>[1], action: Parameters<typeof requireGuildRbac>[2]) =>
    requireGuildRbac(discordClient, page, action);

  // ---- Giveaways ----
  app.get('/api/v1/guilds/:guildId/giveaways', { preHandler: [guard('giveaways', 'view')] }, async (req) => {
    const { guild } = req.guildActor!;
    const { state, page: rawPage } = req.query as { state?: string; page?: string };
    const page = Math.min(1000, Math.max(0, Number.parseInt(rawPage ?? '', 10) || 0));
    const running = state !== 'ended';
    const found = await GiveawayModel.find({
      guildId: guild.id,
      status: running ? 'running' : { $in: ['ended', 'cancelled'] },
    })
      .sort(running ? { endsAt: 1 } : { endedAt: -1 })
      .skip(page * PAGE_SIZE)
      // One more than a page, only to know whether there is another page.
      .limit(PAGE_SIZE + 1)
      .lean<GiveawayDoc[]>();
    return { hasMore: found.length > PAGE_SIZE, giveaways: found.slice(0, PAGE_SIZE).map((g) => present(guild, g)) };
  });

  app.post('/api/v1/guilds/:guildId/giveaways', { preHandler: [guard('giveaways', 'create')] }, async (req, reply) => {
    const cfg = req.guildConfig!;
    if (!cfg.enabledPlugins?.giveaways) return badRequest(reply, 'PLUGIN_OFF', 'Turn this plugin on first.');
    const parsed = GiveawayInputSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
    const { guild } = req.guildActor!;
    const result = await startGiveaway(guild, cfg, req.authUser!.userId, parsed.data);
    if ('error' in result) {
      switch (result.error) {
        case 'channel':
          return badRequest(reply, 'INVALID_CHANNEL', 'Pick a channel from this server.');
        case 'too_many':
          return badRequest(reply, 'TOO_MANY', 'There are already too many giveaways running. End one first.');
        case 'refused':
          return badRequest(reply, 'CANNOT_POST', "NightBot can't post in that channel. Check its permissions there.");
      }
    }
    await log(req, `Started giveaway #${result.giveaway.number}`);
    return { giveaway: present(guild, result.giveaway) };
  });

  async function load(req: FastifyRequest, reply: FastifyReply): Promise<GiveawayDoc | null> {
    const number = Number((req.params as { number: string }).number);
    const found = Number.isInteger(number) ? await findGiveaway(req.guildActor!.guild.id, number) : null;
    if (!found) void reply.code(404).send({ error: 'NOT_FOUND', message: 'This giveaway does not exist any more.' });
    return found;
  }

  app.post(
    '/api/v1/guilds/:guildId/giveaways/:number/end',
    { preHandler: [guard('giveaways', 'edit')] },
    async (req, reply) => {
      const giveaway = await load(req, reply);
      if (!giveaway) return reply;
      const { guild } = req.guildActor!;
      const ended = await endGiveaway(guild, giveaway._id);
      if (!ended) return badRequest(reply, 'ALREADY_OVER', 'This giveaway is already over.');
      await log(req, `Ended giveaway #${giveaway.number}`);
      return { giveaway: present(guild, ended) };
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/giveaways/:number/reroll',
    { preHandler: [guard('giveaways', 'edit')] },
    async (req, reply) => {
      const giveaway = await load(req, reply);
      if (!giveaway) return reply;
      const replace = (req.body as { replace?: unknown } | null)?.replace;
      const result = await rerollGiveaway(
        req.guildActor!.guild,
        req.guildConfig!,
        giveaway,
        isSnowflake(replace) ? replace : null
      );
      if (!result.ok) {
        switch (result.error) {
          case 'not_ended':
            return badRequest(reply, 'NOT_ENDED', 'This giveaway has not ended yet.');
          case 'not_a_winner':
            return badRequest(reply, 'NOT_A_WINNER', 'That member is not a winner any more. Reload the page.');
          case 'nobody':
            return badRequest(reply, 'NOBODY_LEFT', 'There is nobody left to draw.');
        }
      }
      await log(req, `Drew new winners for giveaway #${giveaway.number}`);
      return { ok: true };
    }
  );

  app.delete(
    '/api/v1/guilds/:guildId/giveaways/:number',
    { preHandler: [guard('giveaways', 'delete')] },
    async (req, reply) => {
      const giveaway = await load(req, reply);
      if (!giveaway) return reply;
      if (!(await cancelGiveaway(req.guildActor!.guild, req.guildConfig!, giveaway._id))) {
        return badRequest(reply, 'ALREADY_OVER', 'This giveaway is already over.');
      }
      await log(req, `Cancelled giveaway #${giveaway.number}`);
      return { ok: true };
    }
  );

  // ---- Birthdays ----
  app.get('/api/v1/guilds/:guildId/birthdays', { preHandler: [guard('birthdays', 'view')] }, async (req) => {
    const { guild } = req.guildActor!;
    const next = await nextBirthdays(guild.id, req.guildConfig!.birthdays.timeZone, 10);
    return { next: next.map(({ userId, day, month }) => ({ userId, name: nameOf(guild, userId), day, month })) };
  });

  // ---- Invite Tracker ----
  app.get('/api/v1/guilds/:guildId/invite-tracker', { preHandler: [guard('invite-tracker', 'view')] }, async (req) => {
    const { guild } = req.guildActor!;
    const top = await topInviters(guild.id, 25);
    return {
      canSeeInvites: guild.members.me?.permissions.has(PermissionFlagsBits.ManageGuild) ?? false,
      top: top.map(({ inviterId, count }) => ({ userId: inviterId, name: nameOf(guild, inviterId), count })),
    };
  });
}
