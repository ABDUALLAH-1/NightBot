import { PermissionFlagsBits, type Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { TempVoiceModel, type TempVoiceDoc } from '../../db/models/Voice.js';
import { counterOptions, lobbyOptions } from '../../services/tempVoice.js';
import { recordUsageLog } from '../../services/usageLogService.js';
import { requireGuildRbac } from '../middleware/auth.js';
import { createRateLimiter } from '../rateLimit.js';

/** What NightBot needs for voice channels, by the name Discord shows. */
const NEEDED: Array<[bigint, string]> = [
  [PermissionFlagsBits.ManageChannels, 'Manage Channels'],
  [PermissionFlagsBits.ManageRoles, 'Manage Roles'],
  [PermissionFlagsBits.MoveMembers, 'Move Members'],
  [PermissionFlagsBits.ViewChannel, 'View Channels'],
  [PermissionFlagsBits.Connect, 'Connect'],
  [PermissionFlagsBits.SendMessages, 'Send Messages'],
  [PermissionFlagsBits.EmbedLinks, 'Embed Links'],
];

export async function registerVoiceRoutes(app: FastifyInstance, discordClient: Client) {
  const channelLimiter = createRateLimiter('voice-channel', 10, 60_000);

  app.get(
    '/api/v1/guilds/:guildId/voice',
    { preHandler: [requireGuildRbac(discordClient, 'voice', 'view')] },
    async (req) => {
      const { guild } = req.guildActor!;
      const open = await TempVoiceModel.find({ guildId: guild.id }).sort({ createdAt: 1 }).lean<TempVoiceDoc[]>();
      return {
        missingPermissions: NEEDED.filter(([bit]) => !guild.members.me?.permissions.has(bit)).map(([, name]) => name),
        open: open.flatMap((doc) => {
          const channel = guild.channels.cache.get(doc.channelId);
          if (!channel?.isVoiceBased()) return [];
          return {
            id: doc.channelId,
            name: channel.name,
            owner: guild.members.cache.get(doc.ownerId)?.displayName ?? doc.ownerId,
            people: channel.members.size,
            locked: doc.locked,
            hidden: doc.hidden,
          };
        }),
      };
    }
  );

  // Makes the voice channel for a Creator Channel or a Live Counter, so staff do not have to.
  app.post(
    '/api/v1/guilds/:guildId/voice/channels',
    { preHandler: [channelLimiter, requireGuildRbac(discordClient, 'voice', 'edit')] },
    async (req, reply) => {
      const kind = (req.body as { kind?: unknown } | null)?.kind;
      if (kind !== 'creator' && kind !== 'counter') return reply.code(400).send({ error: 'VALIDATION_ERROR' });
      const { guild } = req.guildActor!;
      const cfg = req.guildConfig!;
      try {
        const channel = await guild.channels.create(
          kind === 'creator' ? lobbyOptions(cfg) : counterOptions(guild, cfg)
        );
        await recordUsageLog({
          guildId: guild.id,
          kind: 'dashboard',
          actorId: req.authUser!.userId,
          actorTag: req.authUser!.username,
          summary: 'Made a voice channel',
          dangerous: false,
        });
        return { id: channel.id };
      } catch {
        return reply.code(400).send({
          error: 'CANNOT_CREATE',
          message: 'Discord refused. Check that NightBot may manage channels and roles.',
        });
      }
    }
  );
}
