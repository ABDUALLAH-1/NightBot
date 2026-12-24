import { PermissionFlagsBits, type Guild } from 'discord.js';
import type { BotText } from '../i18n/index.js';

const NEEDED: Array<[bigint, BotText]> = [
  [PermissionFlagsBits.ManageRoles, 'Manage Roles'],
  [PermissionFlagsBits.ModerateMembers, 'Timeout Members'],
  [PermissionFlagsBits.KickMembers, 'Kick Members'],
  [PermissionFlagsBits.BanMembers, 'Ban Members'],
  [PermissionFlagsBits.ManageChannels, 'Manage Channels'],
  [PermissionFlagsBits.ViewAuditLog, 'View Audit Log'],
];

/** Permissions that let someone damage a server. */
const POWERFUL = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageWebhooks,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.KickMembers,
];

export interface SecurityHealth {
  missingPermissions: BotText[];
  /** Powerful roles NightBot cannot take away, because they are not below its own. */
  rolesOutOfReach: string[];
}

export function securityHealth(guild: Guild): SecurityHealth {
  const me = guild.members.me;
  const botTop = me?.roles.highest.position ?? 0;
  return {
    missingPermissions: NEEDED.filter(([flag]) => !me?.permissions.has(flag)).map(([, name]) => name),
    rolesOutOfReach: [...guild.roles.cache.values()]
      .filter((r) => r.position >= botTop && r.id !== guild.id && !me?.roles.cache.has(r.id))
      .filter((r) => POWERFUL.some((flag) => r.permissions.has(flag)))
      .map((r) => r.name),
  };
}
