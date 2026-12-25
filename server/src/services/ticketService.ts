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
  type OverwriteData,
  type TextChannel,
} from 'discord.js';
import type { TicketType } from '@nightbot/shared';
import { buildNightEmbed, isMemberAdmin, isMemberMod } from '../bot/commands/helpers.js';
import type { ModalAnswer, ModalFile } from '../bot/modalForm.js';
import { allocateTicketNumber, type GuildConfigDoc } from '../db/models/GuildConfig.js';
import { TicketModel, type TicketDoc } from '../db/models/Tickets.js';
import { tr, trDuration } from '../i18n/index.js';
import { collectMessages, renderTranscript } from './transcript.js';
import { resolveVariables } from './variableEngine.js';

export const TICKET_CLAIM_ID = 'nb_tk_claim';
export const TICKET_CLOSE_ID = 'nb_tk_close';

/** A Discord server can hold 500 channels, so Tickets must never be able to fill it. */
const MAX_OPEN = 100;
const MAX_PER_HOUR = 5;
const HOUR_MS = 3_600_000;
/** How long making a channel may take before the record counts as left over from a crash. */
const OPENING_MS = 60_000;
/** Discord allows 6000 characters in the embeds of one message. */
const MAX_ANSWERS_IN_FIRST_MESSAGE = 3500;

const CAN_TALK = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.AttachFiles,
  PermissionFlagsBits.EmbedLinks,
];

/** Discord refuses to give out permissions the bot does not have itself. */
const talkingBits = (guild: Guild) => CAN_TALK.filter((bit) => guild.members.me?.permissions.has(bit) ?? true);

/** Roles that see every Ticket of this type. Without any, the roles that make someone a moderator. */
function staffRoleIds(guild: Guild, cfg: GuildConfigDoc, type: TicketType): string[] {
  if (type.staffRoles.length > 0) return type.staffRoles.filter((id) => guild.roles.cache.has(id));
  return [...guild.roles.cache.values()]
    .filter(
      (r) =>
        cfg.moderation.moderatorRoles.includes(r.id) ||
        // Administrators see every channel without being let in.
        (!r.managed &&
          r.id !== guild.id &&
          !r.permissions.has(PermissionFlagsBits.Administrator) &&
          (r.permissions.has(PermissionFlagsBits.ModerateMembers) || r.permissions.has(PermissionFlagsBits.BanMembers)))
    )
    .map((r) => r.id);
}

export function isTicketStaff(member: GuildMember, cfg: GuildConfigDoc, typeId: string): boolean {
  const roles = cfg.tickets.types.find((t) => t.id === typeId)?.staffRoles ?? [];
  if (roles.length === 0) return isMemberMod(member, cfg);
  return isMemberAdmin(member) || roles.some((id) => member.roles.cache.has(id));
}

export const canCloseTicket = (member: GuildMember, cfg: GuildConfigDoc, ticket: TicketDoc): boolean =>
  isTicketStaff(member, cfg, ticket.typeId) || (cfg.tickets.membersCanClose && ticket.openerId === member.id);

export const findTicketIn = (guildId: string, channelId: string) =>
  TicketModel.findOne({ guildId, channelId, active: true }).lean<TicketDoc | null>();

export type OpeningProblem =
  { error: 'already'; channelId: string } | { error: 'blocked' | 'busy' | 'often' | 'full' | 'refused' };

const endRecord = (ticket: Pick<TicketDoc, '_id'>, closeReason: string) =>
  TicketModel.updateOne(
    { _id: ticket._id, active: true },
    { $set: { active: false, closingAt: null, closedAt: new Date(), closeReason } }
  );

/** Why this member cannot open a Ticket of this type now, or null. */
export async function openingProblem(
  member: GuildMember,
  cfg: GuildConfigDoc,
  type: TicketType
): Promise<OpeningProblem | null> {
  const { guild } = member;
  if (cfg.tickets.blockedRoles.some((id) => member.roles.cache.has(id))) return { error: 'blocked' };

  const open = await TicketModel.findOne({
    guildId: guild.id,
    openerId: member.id,
    typeId: type.id,
    active: true,
  }).lean<TicketDoc | null>();
  if (open?.channelId && guild.channels.cache.has(open.channelId)) {
    return { error: 'already', channelId: open.channelId };
  }
  if (open && !open.channelId && Date.now() - open.createdAt.getTime() < OPENING_MS) return { error: 'busy' };
  // Its channel is gone, so it must not keep the member from opening another one.
  if (open) await endRecord(open, tr(cfg, 'The channel was deleted'));

  const [inServer, byMember] = await Promise.all([
    TicketModel.countDocuments({ guildId: guild.id, active: true }),
    TicketModel.countDocuments({
      guildId: guild.id,
      openerId: member.id,
      createdAt: { $gt: new Date(Date.now() - HOUR_MS) },
    }),
  ]);
  if (inServer >= MAX_OPEN) return { error: 'full' };
  return byMember >= MAX_PER_HOUR ? { error: 'often' } : null;
}

export function ticketButtons(cfg: GuildConfigDoc, claimedByName: string | null): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(TICKET_CLAIM_ID)
      .setLabel((claimedByName ? tr(cfg, 'Handled by {name}', { name: claimedByName }) : tr(cfg, 'Claim')).slice(0, 80))
      .setStyle(claimedByName ? ButtonStyle.Success : ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(TICKET_CLOSE_ID).setLabel(tr(cfg, 'Close the ticket')).setStyle(ButtonStyle.Danger)
  );
}

/** "Buy a role" and 12 become "buy-a-role-12". Discord allows other alphabets in channel names. */
export function ticketChannelName(typeName: string, number: number): string {
  const name = typeName
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return `${name || 'ticket'}-${number}`;
}

async function createTicketChannel(
  member: GuildMember,
  cfg: GuildConfigDoc,
  type: TicketType,
  number: number
): Promise<TextChannel> {
  const { guild } = member;
  const allow = talkingBits(guild);
  const permissionOverwrites: OverwriteData[] = [
    { id: guild.id, type: OverwriteType.Role, deny: [PermissionFlagsBits.ViewChannel] },
    { id: guild.client.user!.id, type: OverwriteType.Member, allow },
    { id: member.id, type: OverwriteType.Member, allow },
    ...staffRoleIds(guild, cfg, type).map((id) => ({ id, type: OverwriteType.Role, allow })),
  ];
  const create = (parent: string | null) =>
    guild.channels.create({
      name: ticketChannelName(type.name, number),
      type: ChannelType.GuildText,
      parent,
      topic: tr(cfg, 'Ticket #{number}: {type}', { number, type: type.name }),
      permissionOverwrites,
      reason: tr(cfg, 'Ticket opened by {name}', { name: member.user.username }),
    });

  const category = guild.channels.cache.get(type.categoryId ?? '');
  if (category?.type !== ChannelType.GuildCategory) return create(null);
  // A category holds 50 channels. A full one must not stop members from getting help.
  return create(category.id).catch(() => create(null));
}

async function postOpening(
  channel: TextChannel,
  member: GuildMember,
  cfg: GuildConfigDoc,
  type: TicketType,
  number: number,
  answers: ModalAnswer[],
  files: ModalFile[]
): Promise<string> {
  const { guild } = member;
  const roles = type.pingStaff ? type.staffRoles.filter((id) => guild.roles.cache.has(id)) : [];
  const { text } = await resolveVariables(type.openingText, {
    scope: 'message_builder',
    guild: { id: guild.id, name: guild.name, memberCount: guild.memberCount },
    user: {
      id: member.id,
      username: member.user.username,
      globalName: member.user.globalName,
      nickname: member.nickname,
    },
  });
  const title = tr(cfg, 'Ticket #{number}: {type}', { number, type: type.name });
  const given = answers.filter((a) => a.answer);
  const joined = given.map((a) => `**${a.label}**\n${a.answer}`).join('\n\n');
  const fits = joined.length <= MAX_ANSWERS_IN_FIRST_MESSAGE;

  const first = await channel.send({
    content: [`<@${member.id}>`, ...roles.map((id) => `<@&${id}>`)].join(' '),
    embeds: [
      buildNightEmbed(title, text || title),
      ...(joined && fits ? [buildNightEmbed(tr(cfg, 'Answers'), joined)] : []),
    ],
    components: [ticketButtons(cfg, null)],
    allowedMentions: { users: [member.id], roles },
  });
  if (!fits) for (const a of given) await channel.send({ embeds: [buildNightEmbed(a.label, a.answer)] });
  if (files.length > 0) {
    // The links Discord gives for uploaded answers stop working, so the files are posted again.
    await channel.send({ files: files.map((f) => ({ attachment: f.url, name: f.name })) }).catch(() =>
      channel.send({
        content: tr(cfg, 'The files from the form could not be posted. Please send them here again.'),
      })
    );
  }
  return first.id;
}

const isDuplicate = (err: unknown) => (err as { code?: number } | null)?.code === 11000;

export async function openTicket(input: {
  member: GuildMember;
  cfg: GuildConfigDoc;
  type: TicketType;
  answers?: ModalAnswer[];
  files?: ModalFile[];
}): Promise<{ channelId: string } | OpeningProblem> {
  const { member, cfg, type, answers = [], files = [] } = input;
  const { guild } = member;
  const problem = await openingProblem(member, cfg, type);
  if (problem) return problem;

  // The record comes first: the database lets only one of two simultaneous presses through.
  let ticket: TicketDoc;
  try {
    ticket = await TicketModel.create({
      guildId: guild.id,
      number: await allocateTicketNumber(guild.id),
      typeId: type.id,
      typeName: type.name,
      openerId: member.id,
      openerName: member.user.username,
    });
  } catch (err) {
    if (isDuplicate(err)) return { error: 'busy' };
    throw err;
  }

  let channel: TextChannel | undefined;
  try {
    channel = await createTicketChannel(member, cfg, type, ticket.number);
    await TicketModel.updateOne({ _id: ticket._id }, { $set: { channelId: channel.id } });
    const messageId = await postOpening(channel, member, cfg, type, ticket.number, answers, files);
    await TicketModel.updateOne({ _id: ticket._id }, { $set: { messageId } });
    return { channelId: channel.id };
  } catch (err) {
    console.warn(`[NightBot] Could not open a ticket in ${guild.id}:`, err instanceof Error ? err.message : err);
    await TicketModel.deleteOne({ _id: ticket._id });
    await channel?.delete().catch(() => null);
    return { error: 'refused' };
  }
}

/** Takes a Ticket, or lets go of it when the same person asks again. Admins can take one over. */
export async function claimTicket(
  ticket: TicketDoc,
  member: GuildMember
): Promise<{ ok: boolean; claimedBy: string | null }> {
  if (ticket.claimedBy === member.id) {
    await TicketModel.updateOne({ _id: ticket._id, claimedBy: member.id }, { $set: { claimedBy: null } });
    return { ok: true, claimedBy: null };
  }
  const updated = await TicketModel.findOneAndUpdate(
    { _id: ticket._id, active: true, ...(isMemberAdmin(member) ? {} : { claimedBy: null }) },
    { $set: { claimedBy: member.id } },
    { returnDocument: 'after' }
  ).lean<TicketDoc | null>();
  if (updated) return { ok: true, claimedBy: member.id };
  const now = await TicketModel.findOne({ _id: ticket._id }).lean<TicketDoc | null>();
  return { ok: false, claimedBy: now?.claimedBy ?? null };
}

/** Lets someone into a Ticket, or takes them out again. */
export async function setTicketAccess(channel: TextChannel, userId: string, allowed: boolean): Promise<boolean> {
  try {
    if (allowed) {
      const bits = Object.fromEntries(
        Object.entries(PermissionFlagsBits)
          .filter(([, bit]) => talkingBits(channel.guild).includes(bit))
          .map(([name]) => [name, true])
      );
      await channel.permissionOverwrites.edit(userId, bits, { type: OverwriteType.Member });
    } else {
      await channel.permissionOverwrites.delete(userId);
    }
    return true;
  } catch {
    return false;
  }
}

/** Saves the Transcript where the settings say. Throws when staff would be left without it. */
async function saveTranscript(
  guild: Guild,
  cfg: GuildConfigDoc,
  ticket: TicketDoc,
  channel: TextChannel,
  closer: GuildMember,
  reason: string
): Promise<{ messageCount: number; transcriptUrl: string | null }> {
  const { transcriptChannelId, sendTranscriptToMember } = cfg.tickets;
  if (!transcriptChannelId && !sendTranscriptToMember) return { messageCount: 0, transcriptUrl: null };

  const { messages, complete } = await collectMessages(channel);
  const authors = new Map(messages.map((m) => [m.authorId, m.authorName]));
  const title = tr(cfg, 'Ticket #{number}: {type}', { number: ticket.number, type: ticket.typeName });
  const file = renderTranscript(
    cfg,
    {
      title,
      server: guild.name,
      facts: [
        [tr(cfg, 'Opened by'), ticket.openerName],
        [tr(cfg, 'Closed by'), closer.user.username],
        ...(reason ? [[tr(cfg, 'Reason'), reason] as [string, string]] : []),
      ],
      names: {
        get: (id) =>
          authors.get(id) ??
          guild.members.cache.get(id)?.displayName ??
          guild.channels.cache.get(id)?.name ??
          guild.roles.cache.get(id)?.name,
      },
    },
    messages,
    complete
  );
  const files = [{ attachment: file, name: `ticket-${ticket.number}.html` }];

  let transcriptUrl: string | null = null;
  if (transcriptChannelId) {
    const target = await guild.channels.fetch(transcriptChannelId);
    if (!target?.isTextBased() || target.isDMBased()) throw new Error('The transcript channel is gone');
    const lines = [
      tr(cfg, '**Opened by:** <@{user}> ({username})', { user: ticket.openerId, username: ticket.openerName }),
      tr(cfg, '**Closed by:** <@{user}>', { user: closer.id }),
      ticket.claimedBy && tr(cfg, '**Handled by:** <@{user}>', { user: ticket.claimedBy }),
      reason && tr(cfg, '**Reason:** {reason}', { reason }),
      tr(cfg, '**Messages:** {count}', { count: messages.length }),
      tr(cfg, '**Open for:** {time}', { time: trDuration(cfg, Date.now() - ticket.createdAt.getTime()) }),
    ];
    const sent = await target.send({
      embeds: [buildNightEmbed(title, lines.filter(Boolean).join('\n'))],
      files,
      allowedMentions: { parse: [] },
    });
    transcriptUrl = sent.url;
  }

  if (sendTranscriptToMember) {
    const text = tr(cfg, 'Your ticket #{number} in **{server}** was closed. The conversation is in this file.', {
      number: ticket.number,
      server: guild.name,
    });
    const opener = await guild.client.users.fetch(ticket.openerId).catch(() => null);
    // Many people do not accept DMs, so this can never stop a Ticket from closing.
    await opener
      ?.send({
        content: reason ? `${text}\n${tr(cfg, '**Reason:** {reason}', { reason })}` : text,
        files,
        allowedMentions: { parse: [] },
      })
      .catch(() => null);
  }
  return { messageCount: messages.length, transcriptUrl };
}

export type CloseResult = { ok: true; channelDeleted: boolean } | { ok: false; error: 'closing' | 'transcript' };

/** Saves the Transcript, then deletes the channel. When saving fails the Ticket stays open and nothing is lost. */
export async function closeTicket(input: {
  cfg: GuildConfigDoc;
  ticket: TicketDoc;
  channel: TextChannel;
  closer: GuildMember;
  reason: string;
}): Promise<CloseResult> {
  const { cfg, channel, closer } = input;
  const reason = input.reason.trim().slice(0, 500);
  const ticket = await TicketModel.findOneAndUpdate(
    { _id: input.ticket._id, active: true, closingAt: null },
    { $set: { closingAt: new Date() } },
    { returnDocument: 'after' }
  ).lean<TicketDoc | null>();
  if (!ticket) return { ok: false, error: 'closing' };

  let saved: Awaited<ReturnType<typeof saveTranscript>>;
  try {
    saved = await saveTranscript(closer.guild, cfg, ticket, channel, closer, reason);
  } catch (err) {
    console.warn(
      `[NightBot] Could not save the transcript of ticket ${ticket.number} in ${ticket.guildId}:`,
      err instanceof Error ? err.message : err
    );
    await TicketModel.updateOne({ _id: ticket._id }, { $set: { closingAt: null } });
    return { ok: false, error: 'transcript' };
  }
  await TicketModel.updateOne(
    { _id: ticket._id },
    {
      $set: {
        ...saved,
        active: false,
        closingAt: null,
        closedBy: closer.id,
        closedAt: new Date(),
        closeReason: reason,
      },
    }
  );
  const channelDeleted = await channel
    .delete(tr(cfg, 'Ticket closed by {name}', { name: closer.user.username }))
    .then(() => true)
    .catch(() => false);
  return { ok: true, channelDeleted };
}

/** Someone deleted the channel by hand, so there is nothing left to save. */
export async function endTicketOfChannel(guildId: string, channelId: string, cfg: GuildConfigDoc): Promise<void> {
  const ticket = await findTicketIn(guildId, channelId);
  if (ticket) await endRecord(ticket, tr(cfg, 'The channel was deleted'));
}

export async function noteOpenerLeft(guild: Guild, userId: string, username: string, cfg: GuildConfigDoc) {
  const open = await TicketModel.find({ guildId: guild.id, openerId: userId, active: true }).lean<TicketDoc[]>();
  for (const ticket of open) {
    const channel = guild.channels.cache.get(ticket.channelId ?? '');
    if (channel?.isTextBased()) {
      await channel
        .send(tr(cfg, '**{name}** left the server. You can close this ticket.', { name: username }))
        .catch(() => null);
    }
  }
}

/** Channels of open Tickets. A Server Backup must not bring them back later. */
export async function openTicketChannelIds(guildId: string): Promise<Set<string>> {
  const open = await TicketModel.find({ guildId, active: true }).select('channelId').lean<TicketDoc[]>();
  return new Set(open.flatMap((t) => t.channelId ?? []));
}

/** Runs at start: ends Tickets whose channel disappeared meanwhile, and frees those a crash left half closed. */
export async function reconcileTickets(client: Client, configOf: (guildId: string) => Promise<GuildConfigDoc>) {
  const guilds = client.guilds.cache.filter((g) => g.available);
  const active = await TicketModel.find({ guildId: { $in: [...guilds.keys()] }, active: true }).lean<TicketDoc[]>();
  for (const ticket of active) {
    if (!guilds.get(ticket.guildId)?.channels.cache.has(ticket.channelId ?? '')) {
      await endRecord(ticket, tr(await configOf(ticket.guildId), 'The channel was deleted'));
    } else if (ticket.closingAt) {
      await TicketModel.updateOne({ _id: ticket._id }, { $set: { closingAt: null } });
    }
  }
}
