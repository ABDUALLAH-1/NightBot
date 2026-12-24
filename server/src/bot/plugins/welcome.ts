import { tr } from '../../i18n/index.js';
import type { GuildMember, PartialGuildMember, TextChannel } from 'discord.js';
import type { MessagePayload, WelcomeMessageItem } from '@nightbot/shared';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { renderMessagePayload } from '../../services/messageRenderer.js';

const joinedBeforeMap = new Map<string, Set<string>>();

async function assignAutoroles(member: GuildMember, cfg: GuildConfigDoc): Promise<void> {
  if (!cfg.enabledPlugins?.welcome) return;
  const w = cfg.welcome;
  if (w.waitForMembershipScreening && member.pending) return;

  const botHighest = member.guild.members.me?.roles.highest.position ?? 0;
  const targetIds = member.user.bot
    ? [...w.botAutoroles, ...(w.ignoreBotsForRegularAutoroles ? [] : w.regularAutoroles)]
    : w.regularAutoroles;

  const safeIds = targetIds.filter((id) => {
    const r = member.guild.roles.cache.get(id);
    return Boolean(r && r.position < botHighest && !r.managed);
  });

  if (safeIds.length > 0) {
    await member.roles.add(safeIds, tr(cfg, 'Welcome')).catch(() => null);
  }
}

async function dispatchWelcomeMessages(
  member: GuildMember | PartialGuildMember,
  kind: WelcomeMessageItem['type'],
  cfg: GuildConfigDoc
): Promise<void> {
  if (!cfg.enabledPlugins?.welcome) return;
  const w = cfg.welcome;
  const items = w.messages.filter((m) => m.type === kind);
  if (items.length === 0) return;

  const guildSeen = joinedBeforeMap.get(member.guild.id) ?? new Set<string>();
  const isRejoin = guildSeen.has(member.id);
  if (kind === 'join') {
    guildSeen.add(member.id);
    joinedBeforeMap.set(member.guild.id, guildSeen);
  }

  for (const item of items) {
    if (kind === 'join' && item.skipOnRejoin && isRejoin) continue;
    const rendered = await renderMessagePayload(item.message as MessagePayload, {
      scope: kind === 'join' ? 'welcome' : 'welcome_leave',
      guild: {
        id: member.guild.id,
        name: member.guild.name,
        memberCount: member.guild.memberCount,
        ownerId: member.guild.ownerId,
      },
      user: {
        id: member.id,
        username: member.user?.username ?? member.id,
        globalName: member.user?.globalName,
        nickname: member.nickname,
        avatarURL: member.user?.displayAvatarURL(),
        createdAtMs: member.user?.createdTimestamp,
        joinedAtMs: member.joinedTimestamp,
      },
    });

    if (item.sendInDm && member.user) {
      await member.user.send(rendered).catch(() => null);
      continue;
    }

    if (item.channelId) {
      const ch = await member.guild.channels.fetch(item.channelId).catch(() => null);
      if (ch && ch.isTextBased() && !ch.isDMBased()) {
        const sent = await (ch as TextChannel).send(rendered).catch(() => null);
        if (sent && item.deleteAfterMinutes && item.deleteAfterMinutes > 0) {
          setTimeout(() => void sent.delete().catch(() => null), item.deleteAfterMinutes * 60_000);
        }
      }
    }
  }
}

export async function handleMemberWelcomeJoin(member: GuildMember, cfg: GuildConfigDoc): Promise<void> {
  if (cfg.welcome.waitForMembershipScreening && member.pending) return;
  await assignAutoroles(member, cfg);
  await dispatchWelcomeMessages(member, 'join', cfg);
}

const BAN_NOTICE_WAIT_MS = 1_500;
const BAN_MEMORY_MS = 60_000;
const recentBans = new Map<string, number>();

/** Discord reports a ban as "banned" plus "left", in either order. This remembers the first half. */
export function noteBan(guildId: string, userId: string, now = Date.now()): void {
  for (const [key, at] of recentBans) if (now - at > BAN_MEMORY_MS) recentBans.delete(key);
  recentBans.set(`${guildId}:${userId}`, now);
}

/** True once per ban, and only right after it: the member may be unbanned and leave again later. */
function takeRecentBan(guildId: string, userId: string): boolean {
  const key = `${guildId}:${userId}`;
  const at = recentBans.get(key);
  recentBans.delete(key);
  return at !== undefined && Date.now() - at <= BAN_MEMORY_MS;
}

export async function handleMemberWelcomeLeave(
  member: GuildMember | PartialGuildMember,
  cfg: GuildConfigDoc
): Promise<void> {
  if (!cfg.enabledPlugins?.welcome) return;
  const hasBanMessage = cfg.welcome.messages.some((m) => m.type === 'ban');
  if (hasBanMessage) await new Promise((resolve) => setTimeout(resolve, BAN_NOTICE_WAIT_MS));
  const banned = takeRecentBan(member.guild.id, member.id);
  await dispatchWelcomeMessages(member, banned && hasBanMessage ? 'ban' : 'goodbye', cfg);
}
