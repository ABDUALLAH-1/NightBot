import { ChannelType, PermissionsBitField, type Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { DASHBOARD_PAGE_KEYS, PLUGINS_REGISTRY, type PluginId } from '@nightbot/shared';
import { ModCaseModel } from '../../db/models/Moderation.js';
import { BanAppealModel, SuggestionModel } from '../../db/models/Community.js';
import { checkDashboardPermission } from '../../services/permissionService.js';
import { updateGuildConfig } from '../../services/guildConfigCache.js';
import { getUsageLogs, recordUsageLog, type UsageLogKind } from '../../services/usageLogService.js';
import { requireGuildRbac } from '../middleware/auth.js';

export async function registerGuildRoutes(app: FastifyInstance, discordClient: Client) {
  app.get(
    '/api/v1/guilds/:guildId/summary',
    { preHandler: [requireGuildRbac(discordClient, 'overview', 'view')] },
    async (req) => {
      const { guildId } = req.params as { guildId: string };
      const guild = discordClient.guilds.cache.get(guildId)!;
      const cfg = req.guildConfig!;
      const user = req.authUser!;

      const member = await guild.members.fetch(user.userId).catch(() => null);
      const isOwner = guild.ownerId === user.userId;
      const isAdminOrManageGuild = Boolean(
        isOwner ||
        member?.permissions.has(PermissionsBitField.Flags.Administrator) ||
        member?.permissions.has(PermissionsBitField.Flags.ManageGuild)
      );
      const memberRoleIds = member ? [...member.roles.cache.keys()] : [];

      const permissionsByPage: Record<string, { view: boolean; create: boolean; edit: boolean; delete: boolean }> = {};
      for (const pageKey of DASHBOARD_PAGE_KEYS) {
        permissionsByPage[pageKey] = {
          view: checkDashboardPermission({
            config: cfg.dashboardPermissions,
            userId: user.userId,
            isOwner,
            isAdminOrManageGuild,
            memberRoleIds,
            pageKey,
            action: 'view',
          }),
          create: checkDashboardPermission({
            config: cfg.dashboardPermissions,
            userId: user.userId,
            isOwner,
            isAdminOrManageGuild,
            memberRoleIds,
            pageKey,
            action: 'create',
          }),
          edit: checkDashboardPermission({
            config: cfg.dashboardPermissions,
            userId: user.userId,
            isOwner,
            isAdminOrManageGuild,
            memberRoleIds,
            pageKey,
            action: 'edit',
          }),
          delete: checkDashboardPermission({
            config: cfg.dashboardPermissions,
            userId: user.userId,
            isOwner,
            isAdminOrManageGuild,
            memberRoleIds,
            pageKey,
            action: 'delete',
          }),
        };
      }

      const [activeCases, pendingAppeals, openSuggestions] = await Promise.all([
        ModCaseModel.countDocuments({ guildId, voided: false }),
        BanAppealModel.countDocuments({ guildId, status: 'pending' }),
        SuggestionModel.countDocuments({ guildId }),
      ]);

      const channels = [...guild.channels.cache.values()]
        .map((c) => ({
          id: c.id,
          name: c.name,
          type: c.type,
          parentId: c.parentId,
          position: 'rawPosition' in c ? c.rawPosition : 0,
          isCategory: c.type === ChannelType.GuildCategory,
          isText: c.isTextBased(),
          isForum: c.type === ChannelType.GuildForum,
          nsfw: 'nsfw' in c ? Boolean(c.nsfw) : false,
        }))
        .sort((a, b) => a.position - b.position);

      const botTop = guild.members.me?.roles.highest.position ?? 0;
      const roles = [...guild.roles.cache.values()]
        .filter((r) => r.id !== guild.id)
        .map((r) => ({
          id: r.id,
          name: r.name,
          color: r.hexColor,
          position: r.position,
          managed: r.managed,
          aboveBot: r.position >= botTop,
          hasDangerousPerms:
            r.permissions.has(PermissionsBitField.Flags.Administrator) ||
            r.permissions.has(PermissionsBitField.Flags.ManageGuild),
          memberCount: r.members.size,
        }))
        .sort((a, b) => b.position - a.position);

      const emojis = [...guild.emojis.cache.values()].map((e) => ({
        id: e.id,
        name: e.name || 'emoji',
        animated: Boolean(e.animated),
        url: e.imageURL(),
      }));

      const stickers = [...guild.stickers.cache.values()].map((s) => ({
        id: s.id,
        name: s.name,
        url: s.url,
      }));

      return {
        guild: {
          id: guild.id,
          name: guild.name,
          iconUrl: guild.iconURL({ size: 128 }),
          memberCount: guild.memberCount,
          boostCount: guild.premiumSubscriptionCount ?? 0,
          premiumTier: guild.premiumTier,
          ownerId: guild.ownerId,
          isOwner,
        },
        stats: {
          activeCases,
          pendingAppeals,
          openSuggestions,
          enabledPluginCount: Object.values(cfg.enabledPlugins ?? {}).filter(Boolean).length,
          totalPlugins: PLUGINS_REGISTRY.length,
        },
        enabledPlugins: cfg.enabledPlugins,
        core: cfg.core,
        permissionsByPage,
        channels,
        roles,
        emojis,
        stickers,
      };
    }
  );

  app.patch(
    '/api/v1/guilds/:guildId/plugins/:pluginId/toggle',
    { preHandler: [requireGuildRbac(discordClient, 'overview', 'edit')] },
    async (req, reply) => {
      const { guildId, pluginId } = req.params as { guildId: string; pluginId: PluginId };
      const { enabled } = (req.body ?? {}) as { enabled?: boolean };
      const meta = PLUGINS_REGISTRY.find((p) => p.id === pluginId);
      if (!meta) {
        return reply.code(404).send({ error: 'PLUGIN_NOT_FOUND' });
      }
      if (pluginId === 'settings') {
        return reply.code(400).send({ error: 'CANNOT_DISABLE_CORE_SETTINGS' });
      }

      const nextVal = typeof enabled === 'boolean' ? enabled : !req.guildConfig!.enabledPlugins[pluginId];
      // Otherwise a hacked admin would simply switch the protection off first.
      const { isOwner } = req.guildActor!;
      if (pluginId === 'security' && !nextVal && req.guildConfig!.antiNuke.enabled && !isOwner) {
        return reply.code(403).send({
          error: 'OWNER_REQUIRED',
          message: 'Anti-nuke is on, so only the owner of the Discord server can turn Security off.',
        });
      }
      const updated = await updateGuildConfig(guildId, {
        $set: { [`enabledPlugins.${pluginId}`]: nextVal },
      });

      await recordUsageLog({
        guildId,
        kind: 'dashboard',
        actorId: req.authUser!.userId,
        actorTag: req.authUser!.username,
        summary: `${nextVal ? 'Enabled' : 'Disabled'} plugin "${meta.defaultName}"`,
        dangerous: false,
      });

      return { enabledPlugins: updated.enabledPlugins };
    }
  );

  app.get(
    '/api/v1/guilds/:guildId/usage-logs',
    { preHandler: [requireGuildRbac(discordClient, 'usage-logs', 'view')] },
    async (req) => {
      const { guildId } = req.params as { guildId: string };
      const { kind } = req.query as { kind?: UsageLogKind };
      const logs = await getUsageLogs(guildId, kind);
      return { logs };
    }
  );
}
