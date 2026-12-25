import type { Text } from '../i18n/index.js';
import type {
  CommandOverrideConfig,
  DashboardPageKey,
  DashboardPermissionsConfig,
  GuildCoreSettings,
  RbacAction,
  RbacEntry,
} from '@nightbot/shared';

export interface CommandPermissionInput {
  isBuiltIn: boolean;
  commandName: string;
  commandEnabled: boolean;
  canDisable: boolean;
  isGuildAdminOrManager: boolean;
  isServerMod: boolean;
  memberRoleIds: string[];
  channelId: string;
  parentChannelId: string | null;
  coreSettings: Pick<GuildCoreSettings, 'ignoredChannels' | 'ignoredRoles' | 'restrictToMods' | 'restrictSayToMods'>;
  commandPerms: Pick<CommandOverrideConfig, 'requiredRoles' | 'ignoredRoles' | 'requiredChannels' | 'ignoredChannels'>;
}

export type CommandPermissionDenyReason =
  | 'COMMAND_DISABLED'
  | 'RESTRICTED_TO_MODS'
  | 'MISSING_REQUIRED_ROLE'
  | 'IGNORED_ROLE'
  | 'WRONG_CHANNEL'
  | 'IGNORED_CHANNEL';

export interface CommandPermissionResult {
  allowed: boolean;
  reason?: CommandPermissionDenyReason;
}

function matchesAnyChannel(channelId: string, parentChannelId: string | null, list: string[]): boolean {
  if (list.length === 0) return false;
  if (list.includes(channelId)) return true;
  return Boolean(parentChannelId && list.includes(parentChannelId));
}

function hasAnyRole(memberRoleIds: string[], targetRoles: string[]): boolean {
  if (targetRoles.length === 0) return false;
  return targetRoles.some((r) => memberRoleIds.includes(r));
}

export function checkCommandPermission(input: CommandPermissionInput): CommandPermissionResult {
  if (input.canDisable && !input.commandEnabled) {
    return { allowed: false, reason: 'COMMAND_DISABLED' };
  }

  // Built-in commands: guild admins/managers and moderators bypass channel/role filters.
  if (input.isBuiltIn) {
    if (input.isGuildAdminOrManager) {
      return { allowed: true };
    }
    const restrictedSay = input.commandName === 'say' && input.coreSettings.restrictSayToMods;
    if ((input.coreSettings.restrictToMods || restrictedSay) && !input.isServerMod) {
      return { allowed: false, reason: 'RESTRICTED_TO_MODS' };
    }
    if (input.isServerMod) {
      return { allowed: true };
    }
    if (
      matchesAnyChannel(input.channelId, input.parentChannelId, [
        ...input.coreSettings.ignoredChannels,
        ...input.commandPerms.ignoredChannels,
      ])
    ) {
      return { allowed: false, reason: 'IGNORED_CHANNEL' };
    }
    if (hasAnyRole(input.memberRoleIds, [...input.coreSettings.ignoredRoles, ...input.commandPerms.ignoredRoles])) {
      return { allowed: false, reason: 'IGNORED_ROLE' };
    }
    if (
      input.commandPerms.requiredChannels.length > 0 &&
      !matchesAnyChannel(input.channelId, input.parentChannelId, input.commandPerms.requiredChannels)
    ) {
      return { allowed: false, reason: 'WRONG_CHANNEL' };
    }
    if (
      input.commandPerms.requiredRoles.length > 0 &&
      !hasAnyRole(input.memberRoleIds, input.commandPerms.requiredRoles)
    ) {
      return { allowed: false, reason: 'MISSING_REQUIRED_ROLE' };
    }
    return { allowed: true };
  }

  // Custom commands: requiredRoles/requiredChannels NEVER bypass even for server admins.
  if (
    input.commandPerms.requiredRoles.length > 0 &&
    !hasAnyRole(input.memberRoleIds, input.commandPerms.requiredRoles)
  ) {
    return { allowed: false, reason: 'MISSING_REQUIRED_ROLE' };
  }
  if (
    input.commandPerms.requiredChannels.length > 0 &&
    !matchesAnyChannel(input.channelId, input.parentChannelId, input.commandPerms.requiredChannels)
  ) {
    return { allowed: false, reason: 'WRONG_CHANNEL' };
  }
  if (matchesAnyChannel(input.channelId, input.parentChannelId, input.commandPerms.ignoredChannels)) {
    return { allowed: false, reason: 'IGNORED_CHANNEL' };
  }
  if (hasAnyRole(input.memberRoleIds, input.commandPerms.ignoredRoles)) {
    return { allowed: false, reason: 'IGNORED_ROLE' };
  }
  if (!input.isGuildAdminOrManager && !input.isServerMod) {
    if (matchesAnyChannel(input.channelId, input.parentChannelId, input.coreSettings.ignoredChannels)) {
      return { allowed: false, reason: 'IGNORED_CHANNEL' };
    }
    if (hasAnyRole(input.memberRoleIds, input.coreSettings.ignoredRoles)) {
      return { allowed: false, reason: 'IGNORED_ROLE' };
    }
  }

  return { allowed: true };
}

export interface DashboardPermissionInput {
  config: DashboardPermissionsConfig;
  userId: string;
  isOwner: boolean;
  isAdminOrManageGuild: boolean;
  memberRoleIds: string[];
  pageKey: DashboardPageKey;
  action: RbacAction;
}

function resolveSyncedEntry(entry: RbacEntry, allEntries: RbacEntry[]): RbacEntry {
  let current: RbacEntry | undefined = entry;
  const visited = new Set<string>([entry.id]);
  while (current?.syncedToEntryId) {
    if (visited.has(current.syncedToEntryId)) break;
    visited.add(current.syncedToEntryId);
    const next = allEntries.find((e) => e.id === current?.syncedToEntryId);
    if (!next) break;
    current = next;
  }
  return current ?? entry;
}

export function checkDashboardPermission(input: DashboardPermissionInput): boolean {
  if (input.isOwner) return true;
  if (input.config.lockToOwnerOnly) return false;
  if (input.isAdminOrManageGuild) return true;
  if (hasAnyRole(input.memberRoleIds, input.config.managerRoles)) return true;

  const matchingEntries = input.config.entries.filter(
    (entry) =>
      (entry.targetType === 'user' && entry.targetId === input.userId) ||
      (entry.targetType === 'role' && input.memberRoleIds.includes(entry.targetId))
  );

  for (const entry of matchingEntries) {
    const resolved = resolveSyncedEntry(entry, input.config.entries);
    if (resolved.pages?.[input.pageKey]?.[input.action] === true) {
      return true;
    }
  }

  return false;
}

export interface RoleSafetyInput {
  actorIsAdmin: boolean;
  actorIsOwner: boolean;
  actorHighestPosition: number;
  botHighestPosition: number;
  targetRole: {
    id: string;
    name: string;
    position: number;
    hasDangerousPerms: boolean;
  };
}

export interface RoleSafetyResult {
  ok: boolean;
  code?: 'ROLE_SAFETY_ADMIN_ESCALATION' | 'ACTOR_ROLE_TOO_LOW' | 'BOT_ROLE_TOO_LOW';
  message?: Text;
}

export function assertRoleSafety(input: RoleSafetyInput): RoleSafetyResult {
  if (!input.actorIsAdmin && !input.actorIsOwner && input.targetRole.hasDangerousPerms) {
    return {
      ok: false,
      code: 'ROLE_SAFETY_ADMIN_ESCALATION',
      message: {
        text: 'Role Safety prevented assigning **{name}** because it holds Administrator/Manage Server permissions.',
        vars: { name: input.targetRole.name },
      },
    };
  }
  if (!input.actorIsOwner && input.targetRole.position >= input.actorHighestPosition) {
    return {
      ok: false,
      code: 'ACTOR_ROLE_TOO_LOW',
      message: {
        text: 'Your highest role is not high enough to manage **{name}**.',
        vars: { name: input.targetRole.name },
      },
    };
  }
  if (input.targetRole.position >= input.botHighestPosition) {
    return {
      ok: false,
      code: 'BOT_ROLE_TOO_LOW',
      message: {
        text: "NightBot's highest role must sit above **{name}** in Server Settings -> Roles.",
        vars: { name: input.targetRole.name },
      },
    };
  }
  return { ok: true };
}
