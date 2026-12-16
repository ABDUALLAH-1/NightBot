import crypto from 'node:crypto';
import type { RobloxBind, RobloxConfig } from '@nightbot/shared';
import type { Guild, GuildMember } from 'discord.js';
import { RobloxExclusionModel, RobloxLinkModel } from '../db/models/Community.js';

export interface RobloxApiAdapter {
  getGroupRank: (robloxUserId: number, groupId: string) => Promise<number>;
  ownsGamepass: (robloxUserId: number, gamepassId: string) => Promise<boolean>;
  ownsAsset: (robloxUserId: number, assetId: string) => Promise<boolean>;
}

export interface RobloxPublicProfile {
  id: number;
  name: string;
  displayName: string;
  description: string;
  created: string;
  isBanned: boolean;
}

export function generateVerificationCode(): string {
  return `nightbot-${crypto.randomBytes(4).toString('hex')}`;
}

export function bioContainsVerificationCode(bio: string, code: string): boolean {
  return bio.toLowerCase().includes(code.toLowerCase());
}

export async function evaluateRobloxBinds(
  robloxUserId: number,
  binds: RobloxBind[],
  adapter: RobloxApiAdapter
): Promise<{ addRoleIds: string[]; removeRoleIds: string[] }> {
  const rankCache = new Map<string, number>();
  const matchedRoles = new Set<string>();
  const candidateRoles = new Set<string>();

  for (const bind of binds) {
    candidateRoles.add(bind.roleId);
    let qualifies = false;

    if (bind.type === 'in_group' || bind.type === 'group_ranks') {
      let rank = rankCache.get(bind.targetId);
      if (rank === undefined) {
        rank = await adapter.getGroupRank(robloxUserId, bind.targetId);
        rankCache.set(bind.targetId, rank);
      }
      if (bind.type === 'in_group') {
        qualifies = rank > 0;
      } else {
        qualifies = (bind.ranks ?? []).includes(rank);
      }
    } else if (bind.type === 'gamepass') {
      qualifies = await adapter.ownsGamepass(robloxUserId, bind.targetId);
    } else if (bind.type === 'asset') {
      qualifies = await adapter.ownsAsset(robloxUserId, bind.targetId);
    }

    if (qualifies) {
      matchedRoles.add(bind.roleId);
    }
  }

  const addRoleIds = [...matchedRoles];
  const removeRoleIds = [...candidateRoles].filter((id) => !matchedRoles.has(id));
  return { addRoleIds, removeRoleIds };
}

export function createPublicRobloxAdapter(): RobloxApiAdapter {
  return {
    async getGroupRank(robloxUserId: number, groupId: string): Promise<number> {
      const res = await fetch(`https://groups.roblox.com/v2/users/${robloxUserId}/groups/roles`);
      if (!res.ok) return 0;
      const body = (await res.json()) as {
        data?: Array<{ group?: { id?: number }; role?: { rank?: number } }>;
      };
      const entry = body.data?.find((g) => String(g.group?.id) === String(groupId));
      return entry?.role?.rank ?? 0;
    },
    async ownsGamepass(robloxUserId: number, gamepassId: string): Promise<boolean> {
      const res = await fetch(
        `https://inventory.roblox.com/v1/users/${robloxUserId}/items/1/${gamepassId}/is-owned`
      );
      if (!res.ok) return false;
      const val = await res.json();
      return Boolean(val);
    },
    async ownsAsset(robloxUserId: number, assetId: string): Promise<boolean> {
      const res = await fetch(
        `https://inventory.roblox.com/v1/users/${robloxUserId}/items/0/${assetId}/is-owned`
      );
      if (!res.ok) return false;
      const val = await res.json();
      return Boolean(val);
    },
  };
}

export async function lookupRobloxUserByUsername(
  username: string
): Promise<RobloxPublicProfile | null> {
  const res = await fetch('https://users.roblox.com/v1/usernames/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usernames: [username], excludeBannedUsers: false }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { data?: Array<{ id: number }> };
  const first = data.data?.[0];
  if (!first) return null;
  return getRobloxUserProfile(first.id);
}

export async function getRobloxUserProfile(userId: number): Promise<RobloxPublicProfile | null> {
  const res = await fetch(`https://users.roblox.com/v1/users/${userId}`);
  if (!res.ok) return null;
  return (await res.json()) as RobloxPublicProfile;
}

export async function searchRobloxUsers(keyword: string) {
  const res = await fetch(
    `https://users.roblox.com/v1/users/search?keyword=${encodeURIComponent(keyword)}&limit=10`
  );
  if (!res.ok) return [];
  const data = (await res.json()) as {
    data?: Array<{ id: number; name: string; displayName: string }>;
  };
  return data.data ?? [];
}

export async function syncMemberRobloxRoles(
  guild: Guild,
  member: GuildMember,
  cfg: RobloxConfig,
  adapter: RobloxApiAdapter = createPublicRobloxAdapter()
): Promise<{
  status: 'synced' | 'unlinked' | 'too_new' | 'excluded';
  robloxUsername?: string;
  addedRoles: string[];
  removedRoles: string[];
}> {
  const link = await RobloxLinkModel.findOne({ discordUserId: member.id }).lean<{
    robloxUserId: number;
    robloxUsername: string;
    robloxCreatedAtMs?: number | null;
  } | null>();

  if (!link) {
    if (cfg.unverifiedRoleId && guild.roles.cache.has(cfg.unverifiedRoleId)) {
      await member.roles.add(cfg.unverifiedRoleId).catch(() => null);
    }
    return { status: 'unlinked', addedRoles: [], removedRoles: [] };
  }

  const excluded = await RobloxExclusionModel.findOne({
    guildId: guild.id,
    robloxUserId: link.robloxUserId,
  }).lean();

  if (excluded) {
    if (cfg.logSettings.excludedAction === 'ban') {
      await member.ban({ reason: 'NightBot Roblox Exclusion List' }).catch(() => null);
    }
    return {
      status: 'excluded',
      robloxUsername: link.robloxUsername,
      addedRoles: [],
      removedRoles: [],
    };
  }

  if (cfg.minAccountAgeDays > 0 && link.robloxCreatedAtMs) {
    const daysOld = (Date.now() - link.robloxCreatedAtMs) / 86_400_000;
    if (daysOld < cfg.minAccountAgeDays) {
      return {
        status: 'too_new',
        robloxUsername: link.robloxUsername,
        addedRoles: [],
        removedRoles: [],
      };
    }
  }

  const { addRoleIds, removeRoleIds } = await evaluateRobloxBinds(
    link.robloxUserId,
    cfg.binds,
    adapter
  );

  if (cfg.verifiedRoleId && !addRoleIds.includes(cfg.verifiedRoleId)) {
    addRoleIds.push(cfg.verifiedRoleId);
  }
  if (cfg.unverifiedRoleId && !removeRoleIds.includes(cfg.unverifiedRoleId)) {
    removeRoleIds.push(cfg.unverifiedRoleId);
  }

  const toAdd = addRoleIds.filter((id) => !member.roles.cache.has(id) && guild.roles.cache.has(id));
  const toRemove = removeRoleIds.filter((id) => member.roles.cache.has(id));

  if (toAdd.length > 0) await member.roles.add(toAdd).catch(() => null);
  if (toRemove.length > 0) await member.roles.remove(toRemove).catch(() => null);

  if (!cfg.dontChangeNicknames && member.manageable) {
    await member.setNickname(link.robloxUsername.slice(0, 32)).catch(() => null);
  }

  return {
    status: 'synced',
    robloxUsername: link.robloxUsername,
    addedRoles: toAdd,
    removedRoles: toRemove,
  };
}
