import { VOICE_LIMITS, type VoiceCreator } from '@nightbot/shared';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  OverwriteType,
  PermissionFlagsBits,
  type Client,
  type Guild,
  type GuildMember,
  type VoiceBasedChannel,
  type VoiceChannel,
  type VoiceState,
} from 'discord.js';
import { buildNightEmbed, isMemberMod, moderatorRoleIds } from '../bot/commands/helpers.js';
import { findBadWord } from '../bot/plugins/automodEngine.js';
import type { GuildConfigDoc } from '../db/models/GuildConfig.js';
import { TempVoiceModel, type SavedAccess, type TempVoiceDoc } from '../db/models/Voice.js';
import { tr, trText, type Text } from '../i18n/index.js';
import { getGuildConfig } from './guildConfigCache.js';
import { noteRename, renameBlockedUntil } from './renameBudget.js';
import { resolveVariables } from './variableEngine.js';
import { voiceOverwrites } from './voiceAccess.js';

/** A Discord server can hold 500 channels, so these must never be able to fill it. */
const MAX_PER_SERVER = 50;
/** Someone who hops in and out of the Creator Channel waits this long for the next channel. */
const COOLDOWN_MS = 10_000;
/** Discord reports a channel that was just made or deleted a moment later or earlier than it answers. */
const REMEMBER_MS = 60_000;

export const VOICE_BUTTON = 'nb_vc:';
export type VoiceAction = 'rename' | 'limit' | 'lock' | 'hide' | 'letin' | 'kick' | 'handover' | 'claim';

/** Channels made by NightBot, so logs can leave them out. */
const own = new Set<string>();
const beingMade = new Map<string, number>();
const makingKey = (guildId: string, name: string) => `${guildId}:${name}`;

/** True for Temporary Channels, also while Discord is still telling us about them. */
export function isTemporaryVoice(channel: { id: string; name: string; type: ChannelType; guildId: string }): boolean {
  if (channel.type !== ChannelType.GuildVoice) return false;
  return own.has(channel.id) || (beingMade.get(makingKey(channel.guildId, channel.name)) ?? 0) > 0;
}

const forgetLater = (channelId: string) => setTimeout(() => own.delete(channelId), REMEMBER_MS).unref();

const humans = (channel: VoiceBasedChannel) => channel.members.filter((m) => !m.user.bot);

const accessOf = (guild: Guild, cfg: GuildConfigDoc, doc: Omit<TempVoiceDoc, '_id' | 'channelId'>) => {
  const mine = guild.members.me?.permissions;
  return voiceOverwrites(doc, {
    everyoneId: guild.id,
    botId: guild.client.user!.id,
    moderatorRoleIds: moderatorRoleIds(guild, cfg),
    botPermissions: !mine || mine.has(PermissionFlagsBits.Administrator) ? null : mine.bitfield,
  });
};

const saveAccess = (channel: VoiceBasedChannel): SavedAccess[] =>
  [...channel.permissionOverwrites.cache.values()].map((o) => ({
    id: o.id,
    type: o.type,
    allow: String(o.allow.bitfield),
    deny: String(o.deny.bitfield),
  }));

// ---- The message with the buttons ----

function panel(cfg: GuildConfigDoc, doc: TempVoiceDoc) {
  const button = (action: VoiceAction, label: string, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(`${VOICE_BUTTON}${action}`).setLabel(label).setStyle(style);
  const on = (active: boolean) => (active ? ButtonStyle.Primary : ButtonStyle.Secondary);
  const lines = [
    tr(cfg, '**Owner:** <@{user}>', { user: doc.ownerId }),
    doc.locked ? tr(cfg, '🔒 Locked: only people you let in can join.') : tr(cfg, '🔓 Open: everyone here can join.'),
    doc.hidden && tr(cfg, '👁️ Hidden: only people you let in can see it.'),
    '',
    tr(cfg, 'The channel is deleted when everyone has left. Moderators can always join.'),
  ];
  return {
    embeds: [buildNightEmbed(tr(cfg, 'Your own channel'), lines.filter((l) => l !== false).join('\n'))],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        button('rename', tr(cfg, 'Rename')),
        button('limit', tr(cfg, 'Limit')),
        button('lock', doc.locked ? tr(cfg, 'Unlock') : tr(cfg, 'Lock'), on(doc.locked)),
        button('hide', doc.hidden ? tr(cfg, 'Show') : tr(cfg, 'Hide'), on(doc.hidden))
      ),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        button('letin', tr(cfg, 'Let someone in')),
        button('kick', tr(cfg, 'Kick'), ButtonStyle.Danger),
        button('handover', tr(cfg, 'Hand over')),
        button('claim', tr(cfg, 'Take over'))
      ),
    ],
  };
}

async function refreshPanel(channel: VoiceChannel, cfg: GuildConfigDoc, doc: TempVoiceDoc): Promise<void> {
  if (doc.panelId) await channel.messages.edit(doc.panelId, panel(cfg, doc)).catch(() => null);
}

// ---- Making and deleting ----

async function channelName(member: GuildMember, creator: VoiceCreator): Promise<string> {
  const { text } = await resolveVariables(creator.nameTemplate, {
    scope: 'voice',
    guild: { id: member.guild.id, name: member.guild.name },
    user: {
      id: member.id,
      username: member.user.username,
      globalName: member.user.globalName,
      nickname: member.nickname,
    },
  });
  return text.trim().slice(0, VOICE_LIMITS.NAME) || member.user.username;
}

async function removeChannel(guild: Guild, channelId: string, cfg: GuildConfigDoc): Promise<void> {
  own.add(channelId);
  const channel = guild.channels.cache.get(channelId);
  await channel?.delete(tr(cfg, 'Temporary channel is empty')).catch(() => null);
  // When Discord refused, the record stays, and the next look tries again.
  if (!guild.channels.cache.has(channelId)) await TempVoiceModel.deleteOne({ channelId });
  forgetLater(channelId);
}

async function make(member: GuildMember, creator: VoiceCreator, lobby: VoiceBasedChannel, cfg: GuildConfigDoc) {
  const { guild } = member;
  const name = await channelName(member, creator);
  const start = {
    guildId: guild.id,
    ownerId: member.id,
    base: saveAccess(lobby),
    locked: false,
    hidden: false,
    allowedIds: [],
    bannedIds: [],
    panelId: null,
    createdAt: new Date(),
  };
  const create = (parent: string | null) =>
    guild.channels.create({
      name,
      type: ChannelType.GuildVoice,
      parent,
      userLimit: creator.userLimit,
      bitrate: Math.min(lobby.bitrate, guild.maximumBitrate),
      permissionOverwrites: accessOf(guild, cfg, start),
      reason: tr(cfg, 'Temporary channel for {name}', { name: member.user.username }),
    });

  const key = makingKey(guild.id, name);
  beingMade.set(key, (beingMade.get(key) ?? 0) + 1);
  let channel: VoiceChannel;
  try {
    const wanted = guild.channels.cache.get(creator.categoryId ?? '');
    const parent = wanted?.type === ChannelType.GuildCategory ? wanted.id : lobby.parentId;
    // A category holds 50 channels. A full one must not stop members from talking.
    channel = await create(parent).catch((err) => (parent ? create(null) : Promise.reject(err)));
    own.add(channel.id);
  } finally {
    beingMade.set(key, beingMade.get(key)! - 1);
    if (beingMade.get(key) === 0) beingMade.delete(key);
  }

  try {
    const doc = (await TempVoiceModel.create({ ...start, channelId: channel.id })).toObject() as TempVoiceDoc;
    if (member.voice.channelId !== lobby.id) throw new Error('left before the channel was ready');
    await member.voice.setChannel(channel);
    const sent = await channel
      .send({ content: `<@${member.id}>`, ...panel(cfg, doc), allowedMentions: { users: [member.id] } })
      .catch(() => null);
    if (sent) await TempVoiceModel.updateOne({ channelId: channel.id }, { $set: { panelId: sent.id } });
  } catch (err) {
    console.warn(`[NightBot] Took back a temporary channel in ${guild.id}:`, err instanceof Error ? err.message : err);
    await removeChannel(guild, channel.id, cfg);
  }
}

const opening = new Set<string>();
const openedAt = new Map<string, number>();

async function openFor(member: GuildMember, creator: VoiceCreator, lobby: VoiceBasedChannel, cfg: GuildConfigDoc) {
  const { guild } = member;
  const key = `${guild.id}:${member.id}`;
  if (opening.has(key)) return;
  opening.add(key);
  try {
    const existing = await TempVoiceModel.findOne({
      guildId: guild.id,
      ownerId: member.id,
    }).lean<TempVoiceDoc | null>();
    const old = existing && guild.channels.cache.get(existing.channelId);
    if (old?.isVoiceBased()) {
      await member.voice.setChannel(old).catch(() => null);
      return;
    }
    const wait = (openedAt.get(key) ?? 0) + COOLDOWN_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    if (member.voice.channelId !== lobby.id) return;
    if ((await TempVoiceModel.countDocuments({ guildId: guild.id })) >= MAX_PER_SERVER) return;
    for (const [who, at] of openedAt) if (Date.now() - at > COOLDOWN_MS) openedAt.delete(who);
    openedAt.set(key, Date.now());
    await make(member, creator, lobby, cfg);
  } finally {
    opening.delete(key);
  }
}

async function deleteIfEmpty(guild: Guild, channelId: string, cfg: GuildConfigDoc): Promise<void> {
  const channel = guild.channels.cache.get(channelId);
  if (channel?.isVoiceBased() && humans(channel).size > 0) return;
  if (await TempVoiceModel.exists({ channelId })) await removeChannel(guild, channelId, cfg);
}

/** Called whenever someone joins, leaves, or changes a voice channel. */
export async function handleVoiceMove(before: VoiceState, after: VoiceState, cfg: GuildConfigDoc): Promise<void> {
  if (before.channelId === after.channelId) return;
  // Also while the plugin is off, so channels that are still open do not stay forever.
  if (before.channelId) await deleteIfEmpty(before.guild, before.channelId, cfg);

  const { member, channel } = after;
  if (!channel || !member || member.user.bot || !cfg.enabledPlugins?.voice) return;
  const creator = cfg.voice.creators.find((c) => c.channelId === channel.id);
  if (creator) await openFor(member, creator, channel, cfg);
}

export async function forgetTempVoice(channelId: string): Promise<void> {
  await TempVoiceModel.deleteOne({ channelId });
  forgetLater(channelId);
}

/** Channels that a Server Backup must not bring back later. */
export async function tempVoiceIds(guildId: string): Promise<string[]> {
  const open = await TempVoiceModel.find({ guildId }).select('channelId').lean<TempVoiceDoc[]>();
  return open.map((d) => d.channelId);
}

/** Runs at start, and now and then: deletes what stayed behind, and serves people who are waiting. */
export async function reconcileTempVoice(client: Client): Promise<void> {
  for (const guild of client.guilds.cache.values()) {
    if (!guild.available) continue;
    const cfg = await getGuildConfig(guild.id);
    const open = await TempVoiceModel.find({ guildId: guild.id }).lean<TempVoiceDoc[]>();
    for (const { channelId } of open) {
      if (!guild.channels.cache.has(channelId)) {
        await TempVoiceModel.deleteOne({ channelId });
      } else {
        own.add(channelId);
        await deleteIfEmpty(guild, channelId, cfg);
      }
    }
    if (!cfg.enabledPlugins?.voice) continue;
    for (const creator of cfg.voice.creators) {
      const lobby = guild.channels.cache.get(creator.channelId ?? '');
      if (!lobby?.isVoiceBased()) continue;
      for (const member of humans(lobby).values()) {
        // Not waited for: someone may have to wait for their turn, and the other jobs must go on.
        void openFor(member, creator, lobby, cfg).catch((err) =>
          console.warn('[NightBot] Could not make a temporary channel:', err)
        );
      }
    }
  }
}

let lookedAt = 0;
const LOOK_EVERY_MS = 5 * 60_000;

export async function tidyTempVoice(client: Client, now = Date.now()): Promise<void> {
  if (now - lookedAt < LOOK_EVERY_MS) return;
  lookedAt = now;
  await reconcileTempVoice(client);
}

// ---- What the buttons do ----

export const findTempVoice = (guildId: string, channelId: string) =>
  TempVoiceModel.findOne({ guildId, channelId }).lean<TempVoiceDoc | null>();

export const canControl = (member: GuildMember, doc: TempVoiceDoc, cfg: GuildConfigDoc): boolean =>
  doc.ownerId === member.id || isMemberMod(member, cfg);

const NO_RIGHTS: Text = {
  text: 'Discord refused. Check that NightBot may manage channels, manage roles, and move members.',
};

/** Applies the permissions and then saves the change, so the record never says more than what is true. */
async function changeAccess(
  channel: VoiceChannel,
  cfg: GuildConfigDoc,
  doc: TempVoiceDoc,
  change: Partial<Pick<TempVoiceDoc, 'ownerId' | 'locked' | 'hidden' | 'allowedIds' | 'bannedIds'>>
): Promise<boolean> {
  const next = { ...doc, ...change };
  const access = accessOf(channel.guild, cfg, next);
  try {
    await channel.permissionOverwrites.set(access);
  } catch (err) {
    console.warn(
      `[NightBot] Could not change a temporary channel in ${doc.guildId}:`,
      err instanceof Error ? err.message : err
    );
    return false;
  }
  await TempVoiceModel.updateOne({ channelId: channel.id }, { $set: change });
  await refreshPanel(channel, cfg, next);
  return true;
}

export async function toggle(channel: VoiceChannel, cfg: GuildConfigDoc, doc: TempVoiceDoc, what: 'locked' | 'hidden') {
  const value = !doc[what];
  if (!(await changeAccess(channel, cfg, doc, { [what]: value }))) return trText(cfg, NO_RIGHTS);
  if (what === 'locked') {
    return value ? tr(cfg, 'Locked. Use "Let someone in" to invite people.') : tr(cfg, 'Unlocked.');
  }
  return value ? tr(cfg, 'Hidden. Only people you let in can see it.') : tr(cfg, 'Everyone can see it again.');
}

export async function rename(channel: VoiceChannel, cfg: GuildConfigDoc, wanted: string): Promise<string> {
  const name = wanted.trim().slice(0, VOICE_LIMITS.NAME);
  if (!name) return tr(cfg, 'Write a name.');
  const { badWords } = cfg.automod.filters;
  if (cfg.enabledPlugins?.automod && badWords.action !== 'disabled' && findBadWord([name], badWords)) {
    return tr(cfg, 'This name has a word that is not allowed here.');
  }
  const until = renameBlockedUntil(channel.id);
  if (until !== null) {
    return tr(cfg, 'Discord allows two new names in 10 minutes. Try again <t:{time}:R>.', {
      time: Math.ceil(until / 1000),
    });
  }
  noteRename(channel.id);
  return channel
    .setName(name)
    .then(() => tr(cfg, 'Renamed.'))
    .catch(() => trText(cfg, NO_RIGHTS));
}

export async function setLimit(channel: VoiceChannel, cfg: GuildConfigDoc, wanted: string): Promise<string> {
  const limit = wanted.trim() === '' ? 0 : Number(wanted);
  if (!Number.isInteger(limit) || limit < 0 || limit > VOICE_LIMITS.USERS) {
    return tr(cfg, 'Write a number from 0 to 99. 0 means no limit.');
  }
  return channel
    .setUserLimit(limit)
    .then(() =>
      limit === 0 ? tr(cfg, 'There is no limit now.') : tr(cfg, 'Up to {count} people can join now.', { count: limit })
    )
    .catch(() => trText(cfg, NO_RIGHTS));
}

const without = (ids: string[], id: string) => ids.filter((other) => other !== id);

export async function letIn(channel: VoiceChannel, cfg: GuildConfigDoc, doc: TempVoiceDoc, target: GuildMember) {
  const change = {
    allowedIds: [...without(doc.allowedIds, target.id), target.id].slice(-50),
    bannedIds: without(doc.bannedIds, target.id),
  };
  return (await changeAccess(channel, cfg, doc, change))
    ? tr(cfg, '<@{user}> can join now.', { user: target.id })
    : trText(cfg, NO_RIGHTS);
}

export async function kick(channel: VoiceChannel, cfg: GuildConfigDoc, doc: TempVoiceDoc, target: GuildMember) {
  if (target.id === doc.ownerId) return tr(cfg, 'The owner cannot be kicked.');
  if (target.id === channel.guild.client.user?.id || isMemberMod(target, cfg)) {
    return tr(cfg, 'Moderators cannot be kicked.');
  }
  const change = {
    allowedIds: without(doc.allowedIds, target.id),
    bannedIds: [...without(doc.bannedIds, target.id), target.id].slice(-50),
  };
  if (!(await changeAccess(channel, cfg, doc, change))) return trText(cfg, NO_RIGHTS);
  if (target.voice.channelId === channel.id) await target.voice.disconnect().catch(() => null);
  return tr(cfg, '<@{user}> was kicked and cannot come back to this channel.', { user: target.id });
}

export async function handOver(channel: VoiceChannel, cfg: GuildConfigDoc, doc: TempVoiceDoc, target: GuildMember) {
  if (target.user.bot || target.voice.channelId !== channel.id) {
    return tr(cfg, 'Pick someone who is in the channel.');
  }
  const change = { ownerId: target.id, bannedIds: without(doc.bannedIds, target.id) };
  return (await changeAccess(channel, cfg, doc, change))
    ? tr(cfg, 'The channel belongs to <@{user}> now.', { user: target.id })
    : trText(cfg, NO_RIGHTS);
}

/** For the people who stay when the owner has left. */
export async function claim(channel: VoiceChannel, cfg: GuildConfigDoc, doc: TempVoiceDoc, member: GuildMember) {
  if (doc.ownerId === member.id) return tr(cfg, 'This is already your channel.');
  if (member.voice.channelId !== channel.id) return tr(cfg, 'Join the channel first.');
  if (channel.members.has(doc.ownerId)) {
    return tr(cfg, 'The owner is still here. They can hand the channel over to you.');
  }
  return handOver(channel, cfg, doc, member);
}

/** A new Creator Channel, for the dashboard. */
export const lobbyOptions = (cfg: GuildConfigDoc) => ({
  name: tr(cfg, '➕ Create a channel'),
  type: ChannelType.GuildVoice as const,
  reason: tr(cfg, 'Made on the dashboard'),
});

/** A new Live Counter, for the dashboard: everyone sees it, nobody can join. */
export const counterOptions = (guild: Guild, cfg: GuildConfigDoc) => ({
  name: tr(cfg, 'Counter'),
  type: ChannelType.GuildVoice as const,
  permissionOverwrites: [
    { id: guild.id, type: OverwriteType.Role as const, deny: [PermissionFlagsBits.Connect] },
    {
      id: guild.client.user!.id,
      type: OverwriteType.Member as const,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.ManageChannels],
    },
  ],
  reason: tr(cfg, 'Made on the dashboard'),
});
