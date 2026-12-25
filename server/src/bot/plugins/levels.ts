import { levelProgress } from '@nightbot/shared';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type ButtonInteraction,
  type Client,
  type Guild,
  type GuildBasedChannel,
  type GuildMember,
  type Message,
  type VoiceState,
} from 'discord.js';
import { loadEnv } from '../../config/env.js';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { tr } from '../../i18n/index.js';
import { attachCard } from '../../services/cardMessage.js';
import { drawableName } from '../../services/cardText.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { renderLevelCard } from '../../services/imageCard.js';
import {
  earnTextXp,
  earnXp,
  rankOf,
  setInServer,
  takeBackXp,
  topMembers,
  xpOf,
  type MemberInfo,
} from '../../services/levelStore.js';
import { renderMessagePayload } from '../../services/messageRenderer.js';
import { buildNightEmbed, type CommandReplyPayload } from '../commands/helpers.js';
import { payLevelCoins } from './economy.js';
import { reactionRoleBlockReason } from './reactionRoles.js';

const MINUTE_MS = 60_000;
/** A message deleted later than this keeps its XP. */
const REMEMBER_MESSAGES_MS = 15 * MINUTE_MS;
const PAGE_SIZE = 10;
const PAGE_PREFIX = 'nb_lb:';

export const memberInfo = (member: GuildMember): MemberInfo => ({
  guildId: member.guild.id,
  userId: member.id,
  name: member.displayName,
  avatarUrl: member.displayAvatarURL({ size: 64 }),
});

/** Checks the channel, the channel a thread is in, and the category. */
function isIgnored(cfg: GuildConfigDoc, member: GuildMember, channel: GuildBasedChannel): boolean {
  const { ignoredChannels, ignoredRoles } = cfg.levels;
  const places = [channel.id, channel.parentId, channel.parent?.parentId];
  return (
    places.some((id) => id && ignoredChannels.includes(id)) || ignoredRoles.some((id) => member.roles.cache.has(id))
  );
}

const rewardIds = (cfg: GuildConfigDoc, wanted: (level: number) => boolean) => [
  ...new Set(cfg.levels.rewards.filter((r) => wanted(r.level)).map((r) => r.roleId)),
];

/** Gives every Level Reward up to this level the member does not have yet. */
async function giveLevelRoles(member: GuildMember, cfg: GuildConfigDoc, level: number): Promise<void> {
  const missing = rewardIds(cfg, (needed) => needed <= level).filter((id) => {
    const role = member.guild.roles.cache.get(id);
    return role && !member.roles.cache.has(id) && !reactionRoleBlockReason(member.guild, role);
  });
  if (missing.length === 0) return;
  await member.roles
    .add(missing, tr(cfg, 'Reached level {level}', { level }))
    .catch((err) => console.warn(`[NightBot] Could not give level roles in ${member.guild.id}:`, err?.message ?? err));
}

/** After staff changed someone's XP: also takes away rewards above the new level. */
export async function syncLevelRoles(member: GuildMember, cfg: GuildConfigDoc, level: number): Promise<void> {
  const earned = rewardIds(cfg, (needed) => needed <= level);
  const tooHigh = rewardIds(cfg, (needed) => needed > level).filter(
    (id) => !earned.includes(id) && member.roles.cache.has(id)
  );
  if (tooHigh.length > 0) {
    await member.roles.remove(tooHigh, tr(cfg, 'XP was changed by staff')).catch(() => null);
  }
  await giveLevelRoles(member, cfg, level);
}

/** The Level Card of a member, or null when no card can be drawn now. */
async function levelCard(member: GuildMember, cfg: GuildConfigDoc, xp: number, rank: number): Promise<Buffer | null> {
  return renderLevelCard({
    guildId: member.guild.id,
    cfg,
    style: cfg.levels.card,
    name: drawableName(member.displayName, member.user.username),
    avatarUrl: member.displayAvatarURL({ extension: 'png', forceStatic: true, size: 256 }),
    rank,
    ...levelProgress(xp),
  });
}

async function levelUp(
  member: GuildMember,
  cfg: GuildConfigDoc,
  level: number,
  channel: GuildBasedChannel | null
): Promise<void> {
  await giveLevelRoles(member, cfg, level);
  await payLevelCoins(cfg, member.guild.id, member.id, level);
  const { where, channelId, message, showCard } = cfg.levels.announce;
  if (where === 'off') return;

  const { guild } = member;
  const xp = await xpOf(guild.id, member.id);
  const rendered = await renderMessagePayload(message, {
    scope: 'levels',
    guild: { id: guild.id, name: guild.name, memberCount: guild.memberCount },
    user: {
      id: member.id,
      username: member.user.username,
      globalName: member.user.globalName,
      nickname: member.nickname,
      avatarURL: member.displayAvatarURL(),
    },
    level: { level, xp },
  });
  const card = showCard ? await levelCard(member, cfg, xp, await rankOf(guild.id, xp)) : null;
  const body = attachCard(
    // Only ever pings the member, whatever their name or the text says.
    { ...rendered, allowedMentions: message.allowMentions === false ? { parse: [] } : { users: [member.id] } },
    card
  );
  if (where === 'dm') {
    await member.send(body).catch(() => null);
    return;
  }
  const target = where === 'same' ? channel : await guild.channels.fetch(channelId ?? '').catch(() => null);
  if (target?.isTextBased()) await target.send(body).catch(() => null);
}

const randomBetween = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));

/** Messages that earned XP, oldest first, so it can be taken back when they are deleted. */
const rewarded = new Map<string, { guildId: string; userId: string; amount: number; at: number }>();

/** Called for messages that are no command and that Automod left alone. */
export async function awardMessageXp(message: Message, cfg: GuildConfigDoc): Promise<void> {
  const { member, guild, channel } = message;
  const { textXp } = cfg.levels;
  if (!cfg.enabledPlugins?.levels || !textXp.enabled || !guild || !member || message.system || channel.isDMBased()) {
    return;
  }
  if (isIgnored(cfg, member, channel)) return;

  const amount = randomBetween(textXp.min, textXp.max);
  const { earned, newLevel } = await earnTextXp(memberInfo(member), amount, textXp.cooldownSec * 1000);
  if (earned > 0) {
    const now = Date.now();
    for (const [id, entry] of rewarded) {
      if (now - entry.at <= REMEMBER_MESSAGES_MS) break;
      rewarded.delete(id);
    }
    rewarded.set(message.id, { guildId: guild.id, userId: member.id, amount: earned, at: now });
  }
  if (newLevel !== null) await levelUp(member, cfg, newLevel, channel);
}

/** Deleted messages earn nothing, whoever deleted them. */
export async function takeBackMessageXp(messageIds: Iterable<string>): Promise<void> {
  for (const id of messageIds) {
    const entry = rewarded.get(id);
    if (!entry || !rewarded.delete(id)) continue;
    if (Date.now() - entry.at <= REMEMBER_MESSAGES_MS) await takeBackXp(entry.guildId, entry.userId, entry.amount);
  }
}

/** Who earns XP in a voice channel now: people who can talk, with someone there who can hear them. */
export function earningInVoice(states: VoiceState[]): VoiceState[] {
  const people = states.filter((s) => s.member && !s.member.user.bot);
  const hearing = people.filter((s) => !s.deaf);
  return people.filter((s) => !s.mute && !s.deaf && !s.suppress && hearing.some((other) => other !== s));
}

let voiceMinuteStart = 0;

/** Called often by the scheduler; gives XP once a minute. */
export async function awardVoiceXp(client: Client, now = Date.now()): Promise<void> {
  if (now - voiceMinuteStart < MINUTE_MS) return;
  // Keeps a steady minute, but does not make up for time NightBot was not running.
  voiceMinuteStart = now - voiceMinuteStart < 2 * MINUTE_MS ? voiceMinuteStart + MINUTE_MS : now;

  for (const guild of client.guilds.cache.values()) {
    if (guild.voiceStates.cache.size === 0) continue;
    const cfg = await getGuildConfig(guild.id);
    const { voiceXp } = cfg.levels;
    if (!cfg.enabledPlugins?.levels || !voiceXp.enabled || voiceXp.perMinute === 0) continue;

    const byChannel = new Map<string, VoiceState[]>();
    for (const state of guild.voiceStates.cache.values()) {
      if (!state.channelId || state.channelId === guild.afkChannelId) continue;
      byChannel.set(state.channelId, [...(byChannel.get(state.channelId) ?? []), state]);
    }
    for (const states of byChannel.values()) {
      for (const { member, channel } of earningInVoice(states)) {
        if (!member || !channel || isIgnored(cfg, member, channel)) continue;
        const newLevel = await earnXp(memberInfo(member), voiceXp.perMinute);
        if (newLevel !== null) await levelUp(member, cfg, newLevel, channel);
      }
    }
  }
}

/** Someone who was here before keeps their XP, so they get their Level Rewards back. */
export async function restoreLevel(member: GuildMember, cfg: GuildConfigDoc): Promise<void> {
  if (member.user.bot) return;
  await setInServer(member.guild.id, member.id, true);
  if (!cfg.enabledPlugins?.levels || cfg.levels.rewards.length === 0) return;
  await giveLevelRoles(member, cfg, levelProgress(await xpOf(member.guild.id, member.id)).level);
}

const formatNumber = (n: number) => n.toLocaleString('en-US');

export async function buildRankReply(member: GuildMember, cfg: GuildConfigDoc): Promise<CommandReplyPayload> {
  const xp = await xpOf(member.guild.id, member.id);
  const rank = await rankOf(member.guild.id, xp);
  const card = await levelCard(member, cfg, xp, rank);
  if (card) return { files: [{ attachment: card, name: 'level.png' }] };
  const { level, into, needed } = levelProgress(xp);
  return {
    embed: buildNightEmbed(
      member.displayName,
      [
        tr(cfg, '**Level:** {level}', { level }),
        tr(cfg, '**Rank:** #{rank}', { rank: formatNumber(rank) }),
        tr(cfg, '**XP:** {into} / {needed}', { into: formatNumber(into), needed: formatNumber(needed) }),
      ].join('\n')
    ),
  };
}

/** One page of the server's leaderboard, with buttons to turn it. */
export async function buildLeaderboard(
  guild: Guild,
  cfg: GuildConfigDoc,
  wantedPage: number
): Promise<CommandReplyPayload> {
  const load = (page: number) => topMembers(guild.id, page * PAGE_SIZE, PAGE_SIZE);
  let page = Math.max(0, wantedPage);
  const found = await load(page);
  let { members } = found;
  const lastPage = Math.max(0, Math.ceil(found.total / PAGE_SIZE) - 1);
  if (page > lastPage) {
    page = lastPage;
    members = (await load(page)).members;
  }
  const lines = members.map((m, i) =>
    tr(cfg, '**{place}.** <@{user}> · level {level} · {xp} XP', {
      place: page * PAGE_SIZE + i + 1,
      user: m.userId,
      level: levelProgress(m.xp).level,
      xp: formatNumber(m.xp),
    })
  );
  const button = (target: number, label: string, disabled: boolean) =>
    new ButtonBuilder()
      .setCustomId(`${PAGE_PREFIX}${target}`)
      .setLabel(label)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled);
  const buttons = lastPage > 0 ? [button(page - 1, '◀', page === 0), button(page + 1, '▶', page === lastPage)] : [];
  if (cfg.levels.webLeaderboard) {
    buttons.push(
      new ButtonBuilder()
        .setStyle(ButtonStyle.Link)
        .setURL(`${loadEnv().publicUrl}/leaderboard/${guild.id}`)
        .setLabel(tr(cfg, 'Open on the website'))
    );
  }
  return {
    embed: buildNightEmbed(
      tr(cfg, 'Leaderboard of {server}', { server: guild.name }),
      lines.join('\n') || tr(cfg, 'Nobody has earned XP yet.')
    ),
    components: buttons.length > 0 ? [new ActionRowBuilder<ButtonBuilder>().addComponents(buttons)] : [],
  };
}

export const isLeaderboardButton = (customId: string) => customId.startsWith(PAGE_PREFIX);

export async function handleLeaderboardButton(interaction: ButtonInteraction): Promise<void> {
  if (!interaction.guild) return;
  const cfg = await getGuildConfig(interaction.guild.id);
  if (!cfg.enabledPlugins?.levels) return void (await interaction.deferUpdate());
  await interaction.deferUpdate();
  const page = Number.parseInt(interaction.customId.slice(PAGE_PREFIX.length), 10) || 0;
  const { embed, components } = await buildLeaderboard(interaction.guild, cfg, page);
  await interaction.editReply({ embeds: embed ? [embed] : [], components }).catch(() => null);
}
