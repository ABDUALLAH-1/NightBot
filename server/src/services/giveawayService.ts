import { GIVEAWAY_LIMITS, levelProgress, type GiveawayInput } from '@nightbot/shared';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  DiscordAPIError,
  RESTJSONErrorCodes,
  type Client,
  type EmbedBuilder,
  type Guild,
  type GuildMember,
  type GuildTextBasedChannel,
} from 'discord.js';
import { buildNightEmbed, isMemberMod } from '../bot/commands/helpers.js';
import { GiveawayEntryModel, GiveawayModel, type GiveawayDoc } from '../db/models/Events.js';
import { allocateGiveawayNumber, type GuildConfigDoc } from '../db/models/GuildConfig.js';
import { tr } from '../i18n/index.js';
import { getGuildConfig } from './guildConfigCache.js';
import { drawOrder } from './giveawayDraw.js';
import { xpOf } from './levelStore.js';

export const GIVEAWAY_ENTER = 'nb_gw_enter:';
export const GIVEAWAY_LEAVE = 'nb_gw_leave:';
const DAY_MS = 86_400_000;
/** Entries are needed for rerolls, so they stay this long after the end. */
const KEEP_ENTRIES_MS = 30 * DAY_MS;
/** A draw that takes longer than this was cut off by a restart. */
const DRAW_TIMEOUT_MS = 5 * 60_000;
const COUNT_EVERY_MS = 15_000;

export const canManageGiveaways = (member: GuildMember, cfg: GuildConfigDoc): boolean =>
  isMemberMod(member, cfg) || cfg.giveaways.managerRoles.some((id) => member.roles.cache.has(id));

const seconds = (date: Date) => Math.floor(date.getTime() / 1000);
const mentions = (ids: string[]) => ids.map((id) => `<@${id}>`).join(', ');

function requirementLines(cfg: GuildConfigDoc, { requirements, bonusEntries }: GiveawayDoc): string[] {
  const { roleIds, minLevel, minAccountDays } = requirements;
  const rules = [
    roleIds.length > 0 && tr(cfg, 'One of these roles: {roles}', { roles: roleIds.map((id) => `<@&${id}>`).join(' ') }),
    minLevel > 0 && tr(cfg, 'Level {level} or higher', { level: minLevel }),
    minAccountDays > 0 && tr(cfg, 'An account that is at least {days} days old', { days: minAccountDays }),
  ].filter(Boolean);
  return [
    ...(rules.length > 0 ? ['', tr(cfg, '**To enter you need:**'), ...rules.map((r) => `• ${r}`)] : []),
    ...(bonusEntries.length > 0
      ? ['', tr(cfg, '**Extra entries:**'), ...bonusEntries.map((b) => `• <@&${b.roleId}> +${b.entries}`)]
      : []),
  ];
}

function giveawayEmbed(cfg: GuildConfigDoc, giveaway: GiveawayDoc): EmbedBuilder {
  const { description, status, endsAt, endedAt, winnerCount, winnerIds, hostId, entryCount, number } = giveaway;
  const facts =
    status === 'running'
      ? [
          tr(cfg, '**Ends:** <t:{time}:R> (<t:{time}:f>)', { time: seconds(endsAt) }),
          tr(cfg, '**Winners:** {count}', { count: winnerCount }),
          tr(cfg, '**Host:** <@{user}>', { user: hostId }),
          ...requirementLines(cfg, giveaway),
        ]
      : status === 'cancelled'
        ? [tr(cfg, 'This giveaway was cancelled.')]
        : [
            winnerIds.length > 0
              ? tr(cfg, '**Won by:** {winners}', { winners: mentions(winnerIds) })
              : tr(cfg, 'Nobody won, because nobody who entered is still here.'),
            tr(cfg, '**Entries:** {count}', { count: entryCount }),
            tr(cfg, '**Ended:** <t:{time}:R>', { time: seconds(endedAt ?? endsAt) }),
          ];
  return buildNightEmbed(
    `🎁 ${giveaway.prize}`,
    [description, description && '', ...facts].filter((line, i) => line || i > 0).join('\n'),
    status === 'running' ? cfg.giveaways.color : '#71717a'
  ).setFooter({ text: tr(cfg, 'Giveaway #{number}', { number }) });
}

function giveawayMessage(cfg: GuildConfigDoc, giveaway: GiveawayDoc) {
  const enter = new ButtonBuilder()
    .setCustomId(`${GIVEAWAY_ENTER}${giveaway._id}`)
    .setEmoji('🎉')
    .setLabel(tr(cfg, 'Enter ({count})', { count: giveaway.entryCount }))
    .setStyle(ButtonStyle.Primary);
  return {
    embeds: [giveawayEmbed(cfg, giveaway)],
    components: giveaway.status === 'running' ? [new ActionRowBuilder<ButtonBuilder>().addComponents(enter)] : [],
  };
}

async function textChannel(guild: Guild, channelId: string): Promise<GuildTextBasedChannel | null> {
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  return channel?.isTextBased() ? channel : null;
}

async function updateMessage(guild: Guild, cfg: GuildConfigDoc, giveaway: GiveawayDoc): Promise<void> {
  if (!giveaway.messageId) return;
  const channel = await textChannel(guild, giveaway.channelId);
  await channel?.messages.edit(giveaway.messageId, giveawayMessage(cfg, giveaway)).catch(() => null);
}

export async function startGiveaway(
  guild: Guild,
  cfg: GuildConfigDoc,
  hostId: string,
  input: GiveawayInput
): Promise<{ giveaway: GiveawayDoc } | { error: 'channel' | 'too_many' | 'refused' }> {
  const channel = await textChannel(guild, input.channelId);
  if (!channel) return { error: 'channel' };
  if ((await GiveawayModel.countDocuments({ guildId: guild.id, status: 'running' })) >= GIVEAWAY_LIMITS.RUNNING) {
    return { error: 'too_many' };
  }
  const { durationMs, pingRoleId, ...details } = input;
  const created = await GiveawayModel.create({
    ...details,
    guildId: guild.id,
    number: await allocateGiveawayNumber(guild.id),
    hostId,
    endsAt: new Date(Date.now() + durationMs),
  });
  const giveaway = created.toObject() as GiveawayDoc;
  try {
    const sent = await channel.send({
      ...(pingRoleId ? { content: `<@&${pingRoleId}>` } : {}),
      ...giveawayMessage(cfg, giveaway),
      allowedMentions: { roles: pingRoleId ? [pingRoleId] : [] },
    });
    giveaway.messageId = sent.id;
    await GiveawayModel.updateOne({ _id: giveaway._id }, { $set: { messageId: sent.id } });
    return { giveaway };
  } catch (err) {
    console.warn(`[NightBot] Could not post a giveaway in ${guild.id}:`, err instanceof Error ? err.message : err);
    await GiveawayModel.deleteOne({ _id: giveaway._id });
    return { error: 'refused' };
  }
}

export const findGiveaway = (guildId: string, number: number) =>
  GiveawayModel.findOne({ guildId, number }).lean<GiveawayDoc | null>();

export type EnterResult =
  | { ok: true; chances: number }
  | { ok: false; error: 'over' | 'already' }
  | { ok: false; error: 'requirements'; missing: string[] };

/** What the member still lacks, in words. */
async function missingRequirements(member: GuildMember, cfg: GuildConfigDoc, giveaway: GiveawayDoc): Promise<string[]> {
  const { roleIds, minLevel, minAccountDays } = giveaway.requirements;
  const missing: string[] = [];
  if (roleIds.length > 0 && !roleIds.some((id) => member.roles.cache.has(id))) {
    missing.push(tr(cfg, 'One of these roles: {roles}', { roles: roleIds.map((id) => `<@&${id}>`).join(' ') }));
  }
  if (minLevel > 0 && levelProgress(await xpOf(member.guild.id, member.id)).level < minLevel) {
    missing.push(tr(cfg, 'Level {level} or higher', { level: minLevel }));
  }
  if (Date.now() - member.user.createdTimestamp < minAccountDays * DAY_MS) {
    missing.push(tr(cfg, 'An account that is at least {days} days old', { days: minAccountDays }));
  }
  return missing;
}

/** Giveaways whose number on the button is out of date. */
const outdated = new Set<string>();

const runningGiveaway = (guildId: string, id: string) =>
  GiveawayModel.findOne({ _id: id, guildId, status: 'running', drawingAt: null, endsAt: { $gt: new Date() } })
    .lean<GiveawayDoc | null>()
    .catch(() => null);

export async function enterGiveaway(member: GuildMember, cfg: GuildConfigDoc, id: string): Promise<EnterResult> {
  const giveaway = await runningGiveaway(member.guild.id, id);
  if (!giveaway) return { ok: false, error: 'over' };
  const missing = await missingRequirements(member, cfg, giveaway);
  if (missing.length > 0) return { ok: false, error: 'requirements', missing };

  const bonus = giveaway.bonusEntries.filter((b) => member.roles.cache.has(b.roleId));
  const chances = 1 + bonus.reduce((sum, b) => sum + b.entries, 0);
  const result = await GiveawayEntryModel.updateOne(
    { giveawayId: giveaway._id, userId: member.id },
    { $setOnInsert: { guildId: member.guild.id, chances } },
    { upsert: true }
  );
  if (result.upsertedCount === 0) return { ok: false, error: 'already' };
  outdated.add(String(giveaway._id));
  return { ok: true, chances };
}

export async function leaveGiveaway(guildId: string, userId: string, id: string): Promise<boolean> {
  const giveaway = await runningGiveaway(guildId, id);
  if (!giveaway) return false;
  const { deletedCount } = await GiveawayEntryModel.deleteOne({ giveawayId: giveaway._id, userId });
  if (deletedCount > 0) outdated.add(String(giveaway._id));
  return deletedCount > 0;
}

/**
 * Whether someone is still in the server. Throws when Discord does not answer: treating that as "left"
 * would take the prize away from everyone.
 */
async function isHere(guild: Guild, userId: string): Promise<boolean> {
  try {
    await guild.members.fetch(userId);
    return true;
  } catch (err) {
    const gone: unknown[] = [RESTJSONErrorCodes.UnknownMember, RESTJSONErrorCodes.UnknownUser];
    if (err instanceof DiscordAPIError && gone.includes(err.code)) return false;
    throw err;
  }
}

/** Draws until there are enough winners who are still in the server. */
async function pickWinners(
  guild: Guild,
  giveaway: GiveawayDoc,
  count: number,
  exclude: string[]
): Promise<{ winners: string[]; entryCount: number }> {
  const entries = await GiveawayEntryModel.find({ giveawayId: giveaway._id })
    .select('userId chances -_id')
    .lean<Array<{ userId: string; chances: number }>>();
  const winners: string[] = [];
  for (const userId of drawOrder(entries)) {
    if (winners.length >= count) break;
    if (!exclude.includes(userId) && (await isHere(guild, userId))) winners.push(userId);
  }
  return { winners, entryCount: entries.length };
}

async function congratulate(
  guild: Guild,
  cfg: GuildConfigDoc,
  giveaway: GiveawayDoc,
  winners: string[]
): Promise<void> {
  const { prize, channelId, messageId } = giveaway;
  const link = messageId ? `https://discord.com/channels/${guild.id}/${channelId}/${messageId}` : '';
  const channel = await textChannel(guild, channelId);
  await channel
    ?.send({
      content:
        winners.length > 0
          ? tr(cfg, '🎉 Congratulations {winners}! You won **{prize}**.', { winners: mentions(winners), prize })
          : tr(cfg, 'The giveaway for **{prize}** is over, but nobody won.', { prize }),
      allowedMentions: { users: winners },
      ...(messageId ? { reply: { messageReference: messageId, failIfNotExists: false } } : {}),
    })
    .catch(() => null);
  if (!cfg.giveaways.dmWinners) return;
  for (const userId of winners) {
    const user = await guild.client.users.fetch(userId).catch(() => null);
    const text = tr(cfg, '🎉 You won **{prize}** in **{server}**! {link}', { prize, server: guild.name, link });
    // Many people do not accept DMs.
    await user?.send(text).catch(() => null);
  }
}

/** Ends a giveaway now. Returns null when it was already over, or is being drawn at this moment. */
export async function endGiveaway(guild: Guild, id: GiveawayDoc['_id']): Promise<GiveawayDoc | null> {
  const now = new Date();
  const giveaway = await GiveawayModel.findOneAndUpdate(
    {
      _id: id,
      guildId: guild.id,
      status: 'running',
      $or: [{ drawingAt: null }, { drawingAt: { $lt: new Date(now.getTime() - DRAW_TIMEOUT_MS) } }],
    },
    { $set: { drawingAt: now } },
    { returnDocument: 'after' }
  ).lean<GiveawayDoc | null>();
  if (!giveaway) return null;

  let picked: Awaited<ReturnType<typeof pickWinners>>;
  try {
    picked = await pickWinners(guild, giveaway, giveaway.winnerCount, []);
  } catch (err) {
    // Still running, so the scheduler tries again soon.
    await GiveawayModel.updateOne({ _id: id }, { $set: { drawingAt: null } });
    throw err;
  }
  const result = {
    status: 'ended' as const,
    drawingAt: null,
    endedAt: now,
    winnerIds: picked.winners,
    entryCount: picked.entryCount,
  };
  // Saved before anything is announced: after a restart the same people have won.
  await GiveawayModel.updateOne({ _id: id }, { $set: result });
  await GiveawayEntryModel.updateMany(
    { giveawayId: id },
    { $set: { deleteAt: new Date(now.getTime() + KEEP_ENTRIES_MS) } }
  );
  outdated.delete(String(id));

  const ended = { ...giveaway, ...result };
  const cfg = await getGuildConfig(guild.id);
  await updateMessage(guild, cfg, ended);
  await congratulate(guild, cfg, ended, picked.winners);
  return ended;
}

export type RerollResult =
  { ok: true; winners: string[] } | { ok: false; error: 'not_ended' | 'not_a_winner' | 'nobody' };

/** Draws again, for one winner or for all. Nobody who already won can be drawn. */
export async function rerollGiveaway(
  guild: Guild,
  cfg: GuildConfigDoc,
  giveaway: GiveawayDoc,
  replace: string | null
): Promise<RerollResult> {
  if (giveaway.status !== 'ended') return { ok: false, error: 'not_ended' };
  if (replace && !giveaway.winnerIds.includes(replace)) return { ok: false, error: 'not_a_winner' };
  const leaving = replace ? [replace] : giveaway.winnerIds;
  const count = replace ? 1 : giveaway.winnerCount;
  const { winners } = await pickWinners(guild, giveaway, count, [...giveaway.winnerIds, ...giveaway.replacedIds]);
  if (winners.length === 0) return { ok: false, error: 'nobody' };

  const winnerIds = [...giveaway.winnerIds.filter((id) => !leaving.includes(id)), ...winners];
  const updated = await GiveawayModel.findOneAndUpdate(
    // Two staff members who press at once must not both replace the same winner.
    { _id: giveaway._id, status: 'ended', winnerIds: giveaway.winnerIds },
    { $set: { winnerIds }, $addToSet: { replacedIds: { $each: leaving } } },
    { returnDocument: 'after' }
  ).lean<GiveawayDoc | null>();
  if (!updated) return { ok: false, error: 'not_a_winner' };
  await updateMessage(guild, cfg, updated);
  await congratulate(guild, cfg, updated, winners);
  return { ok: true, winners };
}

export async function cancelGiveaway(guild: Guild, cfg: GuildConfigDoc, id: GiveawayDoc['_id']): Promise<boolean> {
  const cancelled = await GiveawayModel.findOneAndUpdate(
    { _id: id, guildId: guild.id, status: 'running', drawingAt: null },
    { $set: { status: 'cancelled', endedAt: new Date() } },
    { returnDocument: 'after' }
  ).lean<GiveawayDoc | null>();
  if (!cancelled) return false;
  await GiveawayEntryModel.deleteMany({ giveawayId: id });
  outdated.delete(String(id));
  await updateMessage(guild, cfg, cancelled);
  return true;
}

/** Ends every giveaway whose time is up, also after NightBot was offline. */
export async function endDueGiveaways(client: Client): Promise<void> {
  const due = await GiveawayModel.find({
    status: 'running',
    endsAt: { $lte: new Date() },
    guildId: { $in: [...client.guilds.cache.keys()] },
  })
    .sort({ endsAt: 1 })
    .limit(20)
    .select('guildId')
    .lean<Array<Pick<GiveawayDoc, '_id' | 'guildId'>>>();
  for (const { _id, guildId } of due) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild?.available) continue;
    await endGiveaway(guild, _id).catch((err) =>
      console.warn(`[NightBot] Could not draw a giveaway in ${guildId}, trying again soon:`, err?.message ?? err)
    );
  }
}

let countedAt = 0;

/** Shows the number of entries on the buttons. Not after every press, because Discord limits edits. */
export async function refreshEntryCounts(client: Client, now = Date.now()): Promise<void> {
  if (now - countedAt < COUNT_EVERY_MS || outdated.size === 0) return;
  countedAt = now;
  const ids = [...outdated];
  outdated.clear();
  for (const id of ids) {
    const entryCount = await GiveawayEntryModel.countDocuments({ giveawayId: id });
    const giveaway = await GiveawayModel.findOneAndUpdate(
      { _id: id, status: 'running', drawingAt: null },
      { $set: { entryCount } },
      { returnDocument: 'after' }
    ).lean<GiveawayDoc | null>();
    const guild = giveaway && client.guilds.cache.get(giveaway.guildId);
    if (guild) await updateMessage(guild, await getGuildConfig(guild.id), giveaway);
  }
}
