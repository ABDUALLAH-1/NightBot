import {
  ActionRowBuilder,
  ButtonBuilder,
  MessageFlags,
  type ButtonInteraction,
  type Guild,
  type GuildMember,
  type GuildTextBasedChannel,
  type MessageCreateOptions,
  type MessageEditOptions,
  type ModalSubmitInteraction,
  type TextChannel,
} from 'discord.js';
import type { TicketPanel } from '@nightbot/shared';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import type { TicketDoc } from '../../db/models/Tickets.js';
import { tr } from '../../i18n/index.js';
import { getGuildConfig, updateGuildConfig } from '../../services/guildConfigCache.js';
import { mapButtonStyle, renderMessagePayload } from '../../services/messageRenderer.js';
import {
  canCloseTicket,
  claimTicket,
  closeTicket,
  findTicketIn,
  isTicketStaff,
  openingProblem,
  openTicket,
  TICKET_CLAIM_ID,
  TICKET_CLOSE_ID,
  ticketButtons,
  type CloseResult,
  type OpeningProblem,
} from '../../services/ticketService.js';
import { buildModal, readModal, type ModalField } from '../modalForm.js';

const OPEN_PREFIX = 'nb_tk_open:';
const QUESTIONS_PREFIX = 'nb_tk_form:';
const CLOSE_FORM_ID = 'nb_tk_close_form';

/** Everything Tickets puts on buttons and forms starts like this. */
export const isTicketId = (customId: string) => customId.startsWith('nb_tk_');

export function describeOpeningProblem(cfg: GuildConfigDoc, problem: OpeningProblem): string {
  switch (problem.error) {
    case 'already':
      return tr(cfg, 'You already have an open ticket: <#{channel}>', { channel: problem.channelId });
    case 'blocked':
      return tr(cfg, 'You cannot open tickets in this server.');
    case 'busy':
      return tr(cfg, 'Your ticket is being opened. One moment.');
    case 'often':
      return tr(cfg, 'You opened several tickets in the last hour. Please try again later.');
    case 'full':
      return tr(cfg, 'There are too many open tickets right now. Please try again later.');
    case 'refused':
      return tr(cfg, 'NightBot could not make the ticket. Please tell the staff to check its permissions.');
  }
}

export function describeCloseProblem(cfg: GuildConfigDoc, result: CloseResult): string | null {
  if (result.ok) {
    return result.channelDeleted
      ? null
      : tr(cfg, 'The ticket is closed, but NightBot could not delete this channel. Please delete it yourself.');
  }
  return result.error === 'closing'
    ? tr(cfg, 'This ticket is already being closed.')
    : tr(
        cfg,
        'NightBot could not save the conversation, so the ticket stays open. Staff can check the transcript channel on the dashboard under Tickets.'
      );
}

const ticketType = (cfg: GuildConfigDoc, typeId: string) => cfg.tickets.types.find((t) => t.id === typeId);

type TicketInteraction = ButtonInteraction | ModalSubmitInteraction;

const answerPrivately = (interaction: TicketInteraction, content: string) =>
  interaction.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => null);

async function finishOpening(
  interaction: TicketInteraction,
  cfg: GuildConfigDoc,
  input: Omit<Parameters<typeof openTicket>[0], 'cfg'>
): Promise<void> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const result = await openTicket({ ...input, cfg });
  await interaction.editReply(
    'error' in result
      ? describeOpeningProblem(cfg, result)
      : tr(cfg, 'Your ticket is ready: <#{channel}>', { channel: result.channelId })
  );
}

async function pressOpen(interaction: ButtonInteraction, guild: Guild, cfg: GuildConfigDoc): Promise<void> {
  if (!cfg.enabledPlugins?.tickets) {
    return void (await answerPrivately(interaction, tr(cfg, 'Tickets are off in this server.')));
  }
  const type = ticketType(cfg, interaction.customId.slice(OPEN_PREFIX.length));
  if (!type) return void (await answerPrivately(interaction, tr(cfg, 'This kind of ticket does not exist any more.')));
  const member = await guild.members.fetch(interaction.user.id);
  if (type.questions.length === 0) return finishOpening(interaction, cfg, { member, type });

  // Checked before the questions, so nobody fills in a form for nothing.
  const problem = await openingProblem(member, cfg, type);
  if (problem) return void (await answerPrivately(interaction, describeOpeningProblem(cfg, problem)));
  await interaction.showModal(buildModal(`${QUESTIONS_PREFIX}${type.id}`, type.name, type.questions));
}

async function submitQuestions(interaction: ModalSubmitInteraction, guild: Guild, cfg: GuildConfigDoc): Promise<void> {
  const type = ticketType(cfg, interaction.customId.slice(QUESTIONS_PREFIX.length));
  let form: ReturnType<typeof readModal> | null = null;
  try {
    if (type && cfg.enabledPlugins?.tickets) form = readModal(type.questions, interaction.fields);
  } catch {
    // Staff changed the questions while the member was typing.
  }
  if (!type || !form) {
    return void (await answerPrivately(
      interaction,
      tr(cfg, 'The questions have changed. Please press the button again.')
    ));
  }
  const member = await guild.members.fetch(interaction.user.id);
  await finishOpening(interaction, cfg, { member, type, ...form });
}

/** Claims or releases, and shows it on the button of the first message. Returns what to say in the Ticket. */
export async function claimAndShow(
  channel: TextChannel,
  cfg: GuildConfigDoc,
  ticket: TicketDoc,
  member: GuildMember
): Promise<{ ok: boolean; text: string }> {
  const { ok, claimedBy } = await claimTicket(ticket, member);
  if (!ok) {
    return {
      ok,
      text: claimedBy
        ? tr(cfg, '<@{user}> already handles this ticket.', { user: claimedBy })
        : tr(cfg, 'This ticket is closed.'),
    };
  }
  if (ticket.messageId) {
    await channel.messages
      .edit(ticket.messageId, { components: [ticketButtons(cfg, claimedBy ? member.displayName : null)] })
      .catch(() => null);
  }
  return {
    ok,
    text: claimedBy
      ? tr(cfg, '<@{user}> now handles this ticket.', { user: member.id })
      : tr(cfg, '<@{user}> no longer handles this ticket. Someone else can claim it.', { user: member.id }),
  };
}

const closeQuestion = (cfg: GuildConfigDoc): ModalField[] => [
  { id: 'reason', type: 'paragraph', label: tr(cfg, 'Reason (optional)'), required: false },
];

/** A button or form inside a Ticket channel. The channel says which Ticket it is, so ids cannot be made up. */
async function actInTicket(interaction: TicketInteraction, guild: Guild, cfg: GuildConfigDoc): Promise<void> {
  const channel = interaction.channel as TextChannel | null;
  const ticket = channel ? await findTicketIn(guild.id, channel.id) : null;
  if (!channel || !ticket) return void (await answerPrivately(interaction, tr(cfg, 'This ticket is closed.')));
  const member = await guild.members.fetch(interaction.user.id);

  if (interaction.customId === TICKET_CLAIM_ID) {
    if (!isTicketStaff(member, cfg, ticket.typeId)) {
      return void (await answerPrivately(interaction, tr(cfg, 'Only staff can claim a ticket.')));
    }
    const { ok, text } = await claimAndShow(channel, cfg, ticket, member);
    if (!ok) return void (await answerPrivately(interaction, text));
    await interaction.reply({ content: text, allowedMentions: { parse: [] } });
    return;
  }

  if (!canCloseTicket(member, cfg, ticket)) {
    return void (await answerPrivately(interaction, tr(cfg, 'Only staff can close this ticket.')));
  }
  if (interaction.isButton()) {
    await interaction.showModal(buildModal(CLOSE_FORM_ID, tr(cfg, 'Close the ticket'), closeQuestion(cfg)));
    return;
  }
  await interaction.deferReply();
  const reason = readModal(closeQuestion(cfg), interaction.fields).answers[0]?.answer ?? '';
  const problem = describeCloseProblem(cfg, await closeTicket({ cfg, ticket, channel, closer: member, reason }));
  if (problem) await interaction.editReply(problem);
}

export async function handleTicketInteraction(interaction: TicketInteraction): Promise<void> {
  const { guild, customId } = interaction;
  if (!guild) return;
  const cfg = await getGuildConfig(guild.id);
  if (interaction.isButton() && customId.startsWith(OPEN_PREFIX)) return pressOpen(interaction, guild, cfg);
  if (interaction.isModalSubmit() && customId.startsWith(QUESTIONS_PREFIX)) {
    return submitQuestions(interaction, guild, cfg);
  }
  if ([TICKET_CLAIM_ID, TICKET_CLOSE_ID, CLOSE_FORM_ID].includes(customId)) {
    return actInTicket(interaction, guild, cfg);
  }
}

function panelRows(cfg: GuildConfigDoc, panel: TicketPanel): ActionRowBuilder<ButtonBuilder>[] {
  const buttons = panel.typeIds.flatMap((id) => {
    const type = ticketType(cfg, id);
    if (!type) return [];
    const button = new ButtonBuilder()
      .setCustomId(`${OPEN_PREFIX}${type.id}`)
      .setLabel(type.name.slice(0, 80))
      .setStyle(mapButtonStyle(type.style));
    if (type.emoji) button.setEmoji(type.emoji);
    return [button];
  });
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let i = 0; i < buttons.length; i += 5) {
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(buttons.slice(i, i + 5)));
  }
  return rows;
}

/** Posts a panel, or updates the message when it is already in that channel. Throws when Discord refuses. */
export async function postTicketPanel(
  guild: Guild,
  channel: GuildTextBasedChannel,
  cfg: GuildConfigDoc,
  panel: TicketPanel
): Promise<'posted' | 'updated' | 'no_types'> {
  const rows = panelRows(cfg, panel);
  if (rows.length === 0) return 'no_types';
  const rendered = await renderMessagePayload(panel.message, {
    scope: 'message_builder',
    guild: { id: guild.id, name: guild.name, memberCount: guild.memberCount },
  });
  const body = { ...rendered, components: [...(rendered.components ?? []), ...rows] };

  const before = cfg.ticketPanelPosts?.[panel.id];
  if (before?.channelId === channel.id) {
    // Discord cannot turn some kinds of message into others; then a new one takes its place.
    const edited = await channel.messages
      .edit(before.messageId, { content: null, embeds: [], ...body } as MessageEditOptions)
      .catch(() => null);
    if (edited) return 'updated';
  }
  const sent = await channel.send(body as MessageCreateOptions);
  await updateGuildConfig(guild.id, {
    $set: { [`ticketPanelPosts.${panel.id}`]: { channelId: channel.id, messageId: sent.id } },
  });
  const old = before ? guild.channels.cache.get(before.channelId) : null;
  if (before && old?.isTextBased()) await old.messages.delete(before.messageId).catch(() => null);
  return 'posted';
}
