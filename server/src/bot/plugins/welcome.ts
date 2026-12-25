import { tr } from '../../i18n/index.js';
import type { GuildMember, PartialGuildMember, TextChannel } from 'discord.js';
import type { MessagePayload, WelcomeCard, WelcomeMessageItem } from '@nightbot/shared';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { attachCard, hasContent } from '../../services/cardMessage.js';
import { drawableName } from '../../services/cardText.js';
import { renderWelcomeCard } from '../../services/imageCard.js';
import type { InviteInfo } from '../../services/inviteTracker.js';
import { offerNightNews } from '../../services/nightNewsMessage.js';
import { renderMessagePayload } from '../../services/messageRenderer.js';
import { resolveVariables, type VariableContext } from '../../services/variableEngine.js';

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

async function welcomeCard(
  member: GuildMember | PartialGuildMember,
  card: WelcomeCard,
  context: VariableContext,
  cfg: GuildConfigDoc
): Promise<Buffer | null> {
  const username = member.user?.username ?? member.id;
  const name = drawableName(member.nickname || member.user?.globalName || username, username);
  const user = { ...context.user!, nickname: name, globalName: name };
  const write = async (text: string) =>
    // A mention means nothing in a picture, so the name is written instead.
    (await resolveVariables(text, { ...context, user })).text.replaceAll(`<@${member.id}>`, name);
  return renderWelcomeCard({
    guildId: member.guild.id,
    cfg,
    style: card.style,
    name,
    avatarUrl: member.user?.displayAvatarURL({ extension: 'png', forceStatic: true, size: 256 }) ?? null,
    title: await write(card.title),
    subtitle: await write(card.subtitle),
  });
}

async function dispatchWelcomeMessages(
  member: GuildMember | PartialGuildMember,
  kind: WelcomeMessageItem['type'],
  cfg: GuildConfigDoc,
  invite: InviteInfo | null = null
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
    const context: VariableContext = {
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
      ...(invite && {
        invite: {
          code: invite.code ?? '',
          uses: invite.credits,
          unknown: tr(cfg, 'Unknown'),
          ...(invite.inviterId && {
            inviter: { id: invite.inviterId, username: invite.inviterName ?? tr(cfg, 'Unknown') },
          }),
        },
      }),
    };
    const rendered = attachCard(
      await renderMessagePayload(item.message as MessagePayload, context),
      item.card?.enabled ? await welcomeCard(member, item.card, context, cfg) : null
    );
    if (!hasContent(rendered)) continue;

    if (item.sendInDm && member.user) {
      await member.user.send(rendered).catch(() => null);
      continue;
    }

    if (item.channelId) {
      const ch = await member.guild.channels.fetch(item.channelId).catch(() => null);
      if (ch && ch.isTextBased() && !ch.isDMBased()) {
        const sent = await (ch as TextChannel)
          .send(kind === 'join' ? offerNightNews(rendered, 'welcome', cfg) : rendered)
          .catch(() => null);
        if (sent && item.deleteAfterMinutes && item.deleteAfterMinutes > 0) {
          setTimeout(() => void sent.delete().catch(() => null), item.deleteAfterMinutes * 60_000);
        }
      }
    }
  }
}

/** `invite` is only known while the Invite Tracker is on. */
export async function handleMemberWelcomeJoin(
  member: GuildMember,
  cfg: GuildConfigDoc,
  invite: InviteInfo | null = null
): Promise<void> {
  if (cfg.welcome.waitForMembershipScreening && member.pending) return;
  await assignAutoroles(member, cfg);
  await dispatchWelcomeMessages(member, 'join', cfg, invite);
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
