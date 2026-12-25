import type { RobloxConfig } from '@nightbot/shared';
import type { Client, Guild, GuildMember } from 'discord.js';
import { RobloxLinkModel } from '../db/models/Community.js';
import { GuildConfigModel, type GuildConfigDoc } from '../db/models/GuildConfig.js';
import { renderMessagePayload } from './messageRenderer.js';
import { syncMemberRobloxRoles } from './robloxService.js';
import { tr } from '../i18n/index.js';

export type RobloxSyncResult = Awaited<ReturnType<typeof syncMemberRobloxRoles>>;

async function logRobloxResult(
  guild: Guild,
  member: GuildMember,
  cfg: RobloxConfig,
  status: RobloxSyncResult['status']
): Promise<void> {
  const { logSettings: log, verificationLogChannelId } = cfg;
  const message =
    (status === 'synced' && log.logVerified && log.verifiedMessage) ||
    (status === 'too_new' && log.logTooNew && log.tooNewMessage) ||
    (status === 'excluded' && log.logExcluded && log.excludedMessage) ||
    null;
  if (!message || !verificationLogChannelId) return;

  const channel = await guild.channels.fetch(verificationLogChannelId).catch(() => null);
  if (!channel?.isTextBased() || channel.isDMBased()) return;
  const link = await RobloxLinkModel.findOne({ discordUserId: member.id }).lean<{
    robloxUserId: number;
    robloxUsername: string;
    robloxCreatedAtMs?: number | null;
  } | null>();
  if (!link) return;

  const createdAtMs = link.robloxCreatedAtMs ?? undefined;
  const rendered = await renderMessagePayload(message, {
    scope: 'roblox',
    guild: { id: guild.id, name: guild.name, memberCount: guild.memberCount },
    user: { id: member.id, username: member.user.username },
    roblox: {
      id: link.robloxUserId,
      username: link.robloxUsername,
      createdAtMs,
      daysOld: createdAtMs ? Math.floor((Date.now() - createdAtMs) / 86_400_000) : 0,
    },
  });
  await channel.send(rendered).catch(() => null);
}

/** Gives a freshly linked member their roles in this server and records the outcome in the log channel. */
export async function applyRobloxLink(guild: Guild, member: GuildMember, cfg: RobloxConfig): Promise<RobloxSyncResult> {
  const result = await syncMemberRobloxRoles(guild, member, cfg);
  await logRobloxResult(guild, member, cfg, result.status);
  return result;
}

/** What to tell the member. An account the server turns away must not read like a success. */
export function robloxResultText(result: RobloxSyncResult, cfg: Pick<GuildConfigDoc, 'core' | 'roblox'>): string {
  switch (result.status) {
    case 'synced':
      return tr(cfg, 'Successfully verified as **{robloxUsername}**! Your roles have been synced.', {
        robloxUsername: result.robloxUsername,
      });
    case 'too_new':
      return tr(
        cfg,
        '**{robloxUsername}** is linked, but this server only accepts Roblox accounts that are at least {days} days old.',
        { robloxUsername: result.robloxUsername, days: cfg.roblox.minAccountAgeDays }
      );
    case 'excluded':
      return tr(cfg, "This Roblox account can't be used in this server. Please contact the staff.");
    case 'unlinked':
      return tr(cfg, 'Your Discord account is not linked to a Roblox account yet.');
  }
}

/** Keeps a joining member's Roblox roles and nickname right, in servers that switched this on. */
export async function syncJoiningMember(member: GuildMember, cfg: GuildConfigDoc): Promise<void> {
  if (member.user.bot || !cfg.enabledPlugins?.roblox || !cfg.roblox.keepInSync) return;
  await syncMemberRobloxRoles(member.guild, member, cfg.roblox);
}

/** After linking on the website: update the member in every shared server that keeps roles in sync. */
export async function syncMemberEverywhere(client: Client, discordUserId: string): Promise<void> {
  const configs = await GuildConfigModel.find({
    _id: { $in: [...client.guilds.cache.keys()] },
    'enabledPlugins.roblox': true,
    'roblox.keepInSync': true,
  })
    .select('roblox')
    .lean<Array<{ _id: string; roblox: RobloxConfig }>>();
  for (const cfg of configs) {
    const guild = client.guilds.cache.get(cfg._id);
    const member = await guild?.members.fetch(discordUserId).catch(() => null);
    if (guild && member) await applyRobloxLink(guild, member, cfg.roblox);
  }
}
