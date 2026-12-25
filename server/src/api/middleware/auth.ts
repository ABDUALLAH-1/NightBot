import { PermissionsBitField, type Client, type Guild, type GuildMember } from 'discord.js';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { DashboardPageKey, RbacAction } from '@nightbot/shared';
import { UserSessionModel } from '../../db/models/System.js';
import { type GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { isQuarantined } from '../../services/quarantineService.js';
import { checkDashboardPermission } from '../../services/permissionService.js';
import { decryptToken } from '../../services/tokenCrypto.js';

export interface AuthenticatedUser {
  sessionId: string;
  userId: string;
  username: string;
  globalName: string;
  avatar: string | null;
  accessToken: string;
  scopes: string[];
}

/** The dashboard user's real standing inside the guild, computed once per request. */
export interface GuildActor {
  guild: Guild;
  member: GuildMember | null;
  isOwner: boolean;
  /** Discord Administrator or Manage Server (or owner). */
  isAdminOrManageGuild: boolean;
  memberRoleIds: string[];
  highestRolePosition: number;
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthenticatedUser;
    guildConfig?: GuildConfigDoc;
    guildActor?: GuildActor;
  }
}

export async function resolveOptionalAuthUser(req: FastifyRequest): Promise<AuthenticatedUser | undefined> {
  const cookieToken = req.cookies?.nb_session;
  const authHdr = req.headers.authorization;
  const bearer = authHdr?.startsWith('Bearer ') ? authHdr.slice(7).trim() : undefined;
  const sessionId = cookieToken || bearer;
  if (!sessionId || typeof sessionId !== 'string' || sessionId.length > 128) return undefined;

  const session = await UserSessionModel.findById(sessionId).lean<{
    _id: string;
    userId: string;
    username: string;
    globalName?: string;
    avatar?: string | null;
    accessToken: string;
    scopes?: string[];
    expiresAt: Date;
  } | null>();

  if (!session || new Date(session.expiresAt).getTime() <= Date.now()) {
    return undefined;
  }

  // Unreadable after a SESSION_SECRET change: ask for a new login instead of calling Discord with garbage.
  const accessToken = decryptToken(session.accessToken, session._id);
  if (!accessToken) return undefined;

  return {
    sessionId: session._id,
    userId: session.userId,
    username: session.username,
    globalName: session.globalName || session.username,
    avatar: session.avatar ?? null,
    accessToken,
    scopes: session.scopes ?? [],
  };
}

export async function requireAuth(req: FastifyRequest, reply: FastifyReply) {
  const user = await resolveOptionalAuthUser(req);
  if (!user) {
    return reply.code(401).send({ error: 'UNAUTHORIZED', message: 'Login with Discord required.' });
  }
  req.authUser = user;
}

export async function resolveGuildActor(guild: Guild, userId: string): Promise<GuildActor> {
  const member = await guild.members.fetch(userId).catch(() => null);
  const isOwner = guild.ownerId === userId;
  const isAdminOrManageGuild = Boolean(
    isOwner ||
    member?.permissions.has(PermissionsBitField.Flags.Administrator) ||
    member?.permissions.has(PermissionsBitField.Flags.ManageGuild)
  );
  return {
    guild,
    member,
    isOwner,
    isAdminOrManageGuild,
    memberRoleIds: member ? [...member.roles.cache.keys()] : [],
    highestRolePosition: member?.roles.highest.position ?? 0,
  };
}

export function actorCan(
  cfg: GuildConfigDoc,
  actor: GuildActor,
  userId: string,
  pageKey: DashboardPageKey,
  action: RbacAction
): boolean {
  return checkDashboardPermission({
    config: cfg.dashboardPermissions,
    userId,
    isOwner: actor.isOwner,
    isAdminOrManageGuild: actor.isAdminOrManageGuild,
    memberRoleIds: actor.memberRoleIds,
    pageKey,
    action,
  });
}

export async function runGuildRbacCheck(
  discordClient: Client,
  req: FastifyRequest,
  reply: FastifyReply,
  pageKey: DashboardPageKey,
  action: RbacAction
): Promise<void> {
  await requireAuth(req, reply);
  if (reply.sent) return;

  const { guildId } = req.params as { guildId?: string };
  if (!guildId || !/^\d{17,21}$/.test(guildId)) {
    return void reply.code(400).send({ error: 'MISSING_GUILD_ID' });
  }

  const guild = discordClient.guilds.cache.get(guildId);
  if (!guild) {
    return void reply.code(404).send({ error: 'GUILD_NOT_CONNECTED', message: 'NightBot is not in this server.' });
  }

  const cfg = await getGuildConfig(guildId);
  const user = req.authUser!;
  const actor = await resolveGuildActor(guild, user.userId);

  if (!actor.member && !actor.isOwner) {
    return void reply.code(403).send({ error: 'NOT_A_MEMBER', message: 'You are not a member of this server.' });
  }

  // Dashboard access can be given to a person directly, so losing all roles is not enough to stop them.
  const timedOut = (actor.member?.communicationDisabledUntilTimestamp ?? 0) > Date.now();
  if (!actor.isOwner && timedOut && (await isQuarantined(guildId, user.userId))) {
    return void reply.code(403).send({ error: 'QUARANTINED', message: 'You are in quarantine in this server.' });
  }

  if (!actorCan(cfg, actor, user.userId, pageKey, action)) {
    return void reply.code(403).send({
      error: 'FORBIDDEN',
      pageKey,
      action,
      message: 'You do not have dashboard permission for this action.',
    });
  }

  req.guildConfig = cfg;
  req.guildActor = actor;
}

export function requireGuildRbac(discordClient: Client, pageKey: DashboardPageKey, action: RbacAction) {
  return async function checkRbacHandler(req: FastifyRequest, reply: FastifyReply) {
    await runGuildRbacCheck(discordClient, req, reply, pageKey, action);
  };
}
