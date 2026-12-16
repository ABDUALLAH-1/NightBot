import { describe, it, expect } from 'vitest';
import {
  checkCommandPermission,
  checkDashboardPermission,
  assertRoleSafety,
} from '../services/permissionService.js';

describe('PermissionService', () => {
  it('allows server admins/mods to bypass built-in command restrictions unless disabled, while custom commands never bypass required roles', () => {
    const adminBuiltin = checkCommandPermission({
      isBuiltIn: true,
      commandName: 'avatar',
      commandEnabled: true,
      canDisable: true,
      isGuildAdminOrManager: true,
      isServerMod: false,
      memberRoleIds: [],
      channelId: 'ch1',
      parentChannelId: null,
      coreSettings: {
        ignoredChannels: ['ch1'],
        ignoredRoles: [],
        restrictToMods: true,
        restrictSayToMods: true,
      },
      commandPerms: {
        requiredRoles: ['r_vip'],
        ignoredRoles: [],
        requiredChannels: [],
        ignoredChannels: ['ch1'],
      },
    });
    expect(adminBuiltin.allowed).toBe(true);

    const adminCustom = checkCommandPermission({
      isBuiltIn: false,
      commandName: 'mycc',
      commandEnabled: true,
      canDisable: true,
      isGuildAdminOrManager: true,
      isServerMod: false,
      memberRoleIds: [],
      channelId: 'ch1',
      parentChannelId: null,
      coreSettings: {
        ignoredChannels: ['ch1'],
        ignoredRoles: [],
        restrictToMods: false,
        restrictSayToMods: true,
      },
      commandPerms: {
        requiredRoles: ['r_vip'],
        ignoredRoles: [],
        requiredChannels: [],
        ignoredChannels: [],
      },
    });
    expect(adminCustom.allowed).toBe(false);
    expect(adminCustom.reason).toBe('MISSING_REQUIRED_ROLE');
  });

  it('evaluates dashboard RBAC: owner lock overrides everyone, manager roles grant full access, and synced entries inherit target permissions', () => {
    const permsConfig = {
      lockToOwnerOnly: true,
      managerRoles: ['r_mgr'],
      entries: [
        {
          id: 'e1',
          targetType: 'role' as const,
          targetId: 'r_helper',
          pages: {
            automod: { view: true, create: false, edit: true, delete: false },
          },
        },
        {
          id: 'e2',
          targetType: 'user' as const,
          targetId: 'u_trial',
          syncedToEntryId: 'e1',
          pages: {},
        },
      ],
    };

    expect(
      checkDashboardPermission({
        config: permsConfig,
        userId: 'u_admin',
        isOwner: false,
        isAdminOrManageGuild: true,
        memberRoleIds: ['r_mgr'],
        pageKey: 'automod',
        action: 'edit',
      })
    ).toBe(false);

    const unlocked = { ...permsConfig, lockToOwnerOnly: false };
    expect(
      checkDashboardPermission({
        config: unlocked,
        userId: 'u_trial',
        isOwner: false,
        isAdminOrManageGuild: false,
        memberRoleIds: [],
        pageKey: 'automod',
        action: 'edit',
      })
    ).toBe(true);
    expect(
      checkDashboardPermission({
        config: unlocked,
        userId: 'u_trial',
        isOwner: false,
        isAdminOrManageGuild: false,
        memberRoleIds: [],
        pageKey: 'automod',
        action: 'delete',
      })
    ).toBe(false);
  });

  it('enforces role safety preventing non-admins from granting Administrator or ManageGuild roles and verifying hierarchy', () => {
    const blocked = assertRoleSafety({
      actorIsAdmin: false,
      actorIsOwner: false,
      actorHighestPosition: 20,
      botHighestPosition: 30,
      targetRole: { id: 'r_adm', name: 'Head Admin', position: 10, hasDangerousPerms: true },
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.code).toBe('ROLE_SAFETY_ADMIN_ESCALATION');

    const botTooLow = assertRoleSafety({
      actorIsAdmin: true,
      actorIsOwner: true,
      actorHighestPosition: 50,
      botHighestPosition: 10,
      targetRole: { id: 'r_mod', name: 'Mod', position: 15, hasDangerousPerms: false },
    });
    expect(botTooLow.ok).toBe(false);
    expect(botTooLow.code).toBe('BOT_ROLE_TOO_LOW');
  });
});
