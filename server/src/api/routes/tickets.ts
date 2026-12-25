import { PermissionFlagsBits, type Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { postTicketPanel } from '../../bot/plugins/tickets.js';
import { TicketModel, type TicketDoc } from '../../db/models/Tickets.js';
import { recordUsageLog } from '../../services/usageLogService.js';
import { requireGuildRbac } from '../middleware/auth.js';

const PAGE_SIZE = 25;

/** What NightBot needs to run Tickets, by the name Discord shows. */
const NEEDED: Array<[bigint, string]> = [
  [PermissionFlagsBits.ManageChannels, 'Manage Channels'],
  [PermissionFlagsBits.ManageRoles, 'Manage Roles'],
  [PermissionFlagsBits.ViewChannel, 'View Channels'],
  [PermissionFlagsBits.SendMessages, 'Send Messages'],
  [PermissionFlagsBits.EmbedLinks, 'Embed Links'],
  [PermissionFlagsBits.AttachFiles, 'Attach Files'],
  [PermissionFlagsBits.ReadMessageHistory, 'Read Message History'],
];

export async function registerTicketRoutes(app: FastifyInstance, discordClient: Client) {
  app.get(
    '/api/v1/guilds/:guildId/tickets',
    { preHandler: [requireGuildRbac(discordClient, 'tickets', 'view')] },
    async (req) => {
      const { guild } = req.guildActor!;
      const { state, page: rawPage } = req.query as { state?: string; page?: string };
      const page = Math.min(1000, Math.max(0, Number.parseInt(rawPage ?? '', 10) || 0));
      const found = await TicketModel.find({ guildId: guild.id, active: state !== 'closed' })
        .sort({ createdAt: -1 })
        .skip(page * PAGE_SIZE)
        // One more than a page, only to know whether there is another page.
        .limit(PAGE_SIZE + 1)
        .lean<TicketDoc[]>();
      const nameOf = (id: string | null) => (id ? (guild.members.cache.get(id)?.user.username ?? id) : null);
      return {
        missingPermissions: NEEDED.filter(([bit]) => !guild.members.me?.permissions.has(bit)).map(([, name]) => name),
        hasMore: found.length > PAGE_SIZE,
        tickets: found.slice(0, PAGE_SIZE).map((t) => ({
          _id: String(t._id),
          number: t.number,
          typeName: t.typeName,
          opener: t.openerName || t.openerId,
          claimedBy: nameOf(t.claimedBy),
          closedBy: nameOf(t.closedBy),
          closeReason: t.closeReason,
          createdAt: t.createdAt,
          closedAt: t.closedAt,
          messageCount: t.messageCount,
          /** Where to look: the channel while it is open, the Transcript afterwards. */
          url: t.active
            ? t.channelId && `https://discord.com/channels/${guild.id}/${t.channelId}`
            : (t.transcriptUrl ?? null),
        })),
      };
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/tickets/panels/:panelId/publish',
    { preHandler: [requireGuildRbac(discordClient, 'tickets', 'edit')] },
    async (req, reply) => {
      const { guildId, panelId } = req.params as { guildId: string; panelId: string };
      const { guild } = req.guildActor!;
      const cfg = req.guildConfig!;
      const panel = cfg.tickets.panels.find((p) => p.id === panelId);
      const channel = panel?.channelId ? await guild.channels.fetch(panel.channelId).catch(() => null) : null;
      if (!panel || !channel?.isTextBased() || channel.isDMBased()) {
        return reply
          .code(400)
          .send({ error: 'INVALID_CHANNEL', message: 'Pick a channel for this panel and save before posting.' });
      }
      try {
        const result = await postTicketPanel(guild, channel, cfg, panel);
        if (result === 'no_types') {
          return reply.code(400).send({
            error: 'NO_TYPES',
            message: 'Pick at least one ticket type for this panel and save before posting.',
          });
        }
        await recordUsageLog({
          guildId,
          kind: 'dashboard',
          actorId: req.authUser!.userId,
          actorTag: req.authUser!.username,
          summary: 'Posted a ticket panel',
          dangerous: false,
        });
        return { result };
      } catch (err) {
        console.warn(
          `[NightBot] Could not post a ticket panel in ${guildId}:`,
          err instanceof Error ? err.message : err
        );
        return reply.code(400).send({
          error: 'CANNOT_POST',
          message:
            "Discord refused this message. Check NightBot's permissions in that channel, and the emojis on the buttons.",
        });
      }
    }
  );
}
