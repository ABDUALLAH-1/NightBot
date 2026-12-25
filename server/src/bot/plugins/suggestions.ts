import {
  normalizeArabic,
  type AutomodFilterConfig,
  type ButtonStyleName,
  type MessagePayload,
  type SuggestionsConfig,
} from '@nightbot/shared';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ComponentType,
  MessageFlags,
  MessageFlagsBitField,
  type ButtonInteraction,
  type ForumChannel,
  type Guild,
  type MessageCreateOptions,
  type ModalBuilder,
  type ModalMessageModalSubmitInteraction,
  type ModalSubmitInteraction,
  type TextChannel,
} from 'discord.js';
import { SuggestionModel } from '../../db/models/Community.js';
import { allocateSuggestionNumber, type GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { renderMessagePayload } from '../../services/messageRenderer.js';
import type { VariableContext } from '../../services/variableEngine.js';
import { isMemberAdmin, type UnifiedCommandContext } from '../commands/helpers.js';
import { buildModal, readModal, type ModalAnswer, type ModalFile } from '../modalForm.js';
import { findBadWord } from './automodEngine.js';
import { tr, type HasLanguage } from '../../i18n/index.js';

export const SUGGESTION_OPEN_ID = 'nb_sug_open';
const FORM_ID = 'nb_sug_form';
const REASON_PREFIX = 'nb_sug_reason';
const reasonField = (config: HasLanguage) =>
  ({ id: 'reason', type: 'paragraph', label: tr(config, 'Reason'), required: true }) as const;

/** What a suggestion message is made of. Works for both plain/embed and Components V2 messages. */
type OutgoingMessage = MessageCreateOptions;
type RawComponent = Record<string, unknown>;

type SuggestionSettings = Pick<GuildConfigDoc, 'core' | 'suggestions'>;

/** The stored suggestion, as far as these functions need it. */
interface SuggestionRecord {
  suggestionNumber: number;
  authorId: string;
  authorTag: string;
  text: string;
  status: string;
  upvoters: string[];
  downvoters: string[];
  formFields: Array<{ label: string; answer: string }>;
  columnId?: string | null;
  lastActionName?: string | null;
  reviewedBy?: string | null;
  reviewReason?: string;
  save(): Promise<unknown>;
}

function toDiscordButtonStyle(style: ButtonStyleName): ButtonStyle {
  if (style === 'grey') return ButtonStyle.Secondary;
  if (style === 'green') return ButtonStyle.Success;
  if (style === 'red') return ButtonStyle.Danger;
  if (style === 'link') return ButtonStyle.Link;
  return ButtonStyle.Primary;
}

export function composeSuggestionText(answers: ModalAnswer[]): string {
  if (answers.length === 1) return answers[0]!.answer;
  return answers
    .filter((a) => a.answer)
    .map((a) => `**${a.label}**\n${a.answer}`)
    .join('\n\n');
}

export function suggestionPings(cfg: SuggestionsConfig): string[] {
  return [...new Set([...(cfg.notifyRoles ?? []), ...(cfg.notifyManagers ? cfg.managerRoles : [])])];
}

const voteLabel = (button: SuggestionsConfig['upvoteButton'], fallback: string, votes: number) =>
  `${button.label || fallback} (${votes})`;

function suggestionRows(
  config: SuggestionSettings,
  s: Pick<SuggestionRecord, 'suggestionNumber' | 'upvoters' | 'downvoters'>
) {
  const cfg = config.suggestions;
  const n = s.suggestionNumber;
  const rows: RawComponent[] = [];
  const addRow = (buttons: ButtonBuilder[]) => {
    if (buttons.length === 0) return;
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(buttons).toJSON() as unknown as RawComponent);
  };

  if (cfg.allowMemberVoting) {
    const vote = (id: string, button: SuggestionsConfig['upvoteButton'], fallback: string, votes: number) => {
      const b = new ButtonBuilder()
        .setCustomId(`${id}:${n}`)
        .setLabel(voteLabel(button, fallback, votes))
        .setStyle(toDiscordButtonStyle(button.style));
      return button.emoji ? b.setEmoji(button.emoji) : b;
    };
    addRow([
      vote('nb_sug_up', cfg.upvoteButton, tr(config, 'Upvote'), s.upvoters.length),
      vote('nb_sug_down', cfg.downvoteButton, tr(config, 'Downvote'), s.downvoters.length),
    ]);
  }

  addRow(
    cfg.reviewButtons
      .filter((rb) => rb.label || rb.emoji)
      .slice(0, 5)
      .map((rb) => {
        const btn = new ButtonBuilder();
        if (rb.label) btn.setLabel(rb.label.slice(0, 80));
        if (rb.emoji) btn.setEmoji(rb.emoji);
        if (rb.style === 'link' && rb.linkUrl) return btn.setStyle(ButtonStyle.Link).setURL(rb.linkUrl);
        const style = rb.style === 'link' ? ButtonStyle.Secondary : toDiscordButtonStyle(rb.style);
        return btn.setStyle(style).setCustomId(`nb_sug_act:${n}:${rb.actionId || rb.id}`);
      })
  );
  return rows;
}

const isV2 = (message: OutgoingMessage) =>
  new MessageFlagsBitField(MessageFlagsBitField.resolve((message.flags as number | undefined) ?? 0)).has(
    MessageFlags.IsComponentsV2
  );

/** Adds a line above an ordinary message, or below a Components V2 one (which cannot have plain content). */
function withLine(message: OutgoingMessage, line: string, keepContent = true): OutgoingMessage {
  if (!line) return message;
  if (isV2(message)) {
    const text = { type: ComponentType.TextDisplay, content: line };
    return { ...message, components: [...(message.components ?? []), text] as OutgoingMessage['components'] };
  }
  return { ...message, content: [line, keepContent && message.content].filter(Boolean).join('\n') };
}

function withRows(message: OutgoingMessage, rows: RawComponent[]): OutgoingMessage {
  return { ...message, components: [...(message.components ?? []), ...rows] as OutgoingMessage['components'] };
}

/** Changes the text of the given buttons and leaves everything else in the message as it is. */
export function relabelButtons(components: RawComponent[], labels: Record<string, string>): RawComponent[] {
  return components.map((c) => {
    const next = { ...c };
    const label = labels[String(c.custom_id ?? '')];
    if (label) next.label = label;
    if (Array.isArray(c.components)) next.components = relabelButtons(c.components as RawComponent[], labels);
    if (c.accessory) [next.accessory] = relabelButtons([c.accessory as RawComponent], labels);
    return next;
  });
}

function variablesFor(
  guild: Guild,
  s: Pick<SuggestionRecord, 'suggestionNumber' | 'authorId' | 'authorTag' | 'text' | 'status' | 'formFields'> & {
    upvoters: string[];
    downvoters: string[];
  },
  avatarURL: string | null
): VariableContext {
  return {
    scope: 'suggestions',
    guild: { id: guild.id, name: guild.name, memberCount: guild.memberCount },
    user: { id: s.authorId, username: s.authorTag, avatarURL },
    suggestion: {
      number: s.suggestionNumber,
      text: s.text,
      status: s.status,
      upvotes: s.upvoters.length,
      downvotes: s.downvoters.length,
      formFields: s.formFields,
    },
  };
}

export function buildSuggestionForm(cfg: SuggestionsConfig, prefill = ''): ModalBuilder {
  return buildModal(FORM_ID, cfg.modalTitle, cfg.modalFields, prefill);
}

export function readSuggestionForm(interaction: ModalSubmitInteraction, cfg: SuggestionsConfig) {
  return readModal(cfg.modalFields, interaction.fields);
}

/** Why a suggestion cannot be accepted, or null. */
const simplified = (text: string) => normalizeArabic(text.toLowerCase());

function exclusionReason(ctx: UnifiedCommandContext, text: string): string | null {
  const { config } = ctx;
  const { exclusions } = config.suggestions;
  if (
    exclusions.ignoredChannels.includes(ctx.channelId) ||
    exclusions.ignoredUsers.includes(ctx.authorId) ||
    exclusions.ignoredRoles.some((r) => ctx.member.roles.cache.has(r))
  ) {
    return tr(config, "You can't submit suggestions here.");
  }
  const blocked =
    exclusions.excludedPhrases.find((p) => simplified(text).includes(simplified(p))) ??
    (exclusions.filterAutomodBadWords
      ? findBadWord([text], ctx.config.automod.filters.badWords as AutomodFilterConfig)
      : undefined);
  if (!blocked) return null;
  return exclusions.showMatchedPhrases
    ? tr(config, 'Your suggestion contains a restricted phrase: `{blocked}`.', { blocked })
    : tr(config, 'Your suggestion contains restricted wording and could not be posted.');
}

export async function handleSuggestionSubmission(ctx: UnifiedCommandContext): Promise<void> {
  const { config, guild, member } = ctx;
  const refuse = (content: string) => ctx.reply({ content, ephemeral: true });
  if (!config.enabledPlugins?.suggestions)
    return refuse(tr(config, 'Suggestions plugin is not enabled on this server.'));
  const cfg = config.suggestions;
  if (!cfg.channelId) return refuse(tr(config, 'Suggestions channel has not been configured on the dashboard.'));

  // A typed command cannot open a pop-up by itself, but a button can.
  if (cfg.submissionStyle === 'modal' && cfg.modalFields.length > 0 && !ctx.suggestionForm) {
    const open = new ButtonBuilder()
      .setCustomId(SUGGESTION_OPEN_ID)
      .setLabel(tr(config, 'Open the suggestion form'))
      .setStyle(ButtonStyle.Primary);
    await ctx.reply({
      content: tr(config, 'This server uses a form for suggestions.'),
      components: [new ActionRowBuilder<ButtonBuilder>().addComponents(open)],
    });
    return;
  }

  const answers = ctx.suggestionForm?.answers ?? [];
  const files: ModalFile[] = ctx.suggestionForm?.files ?? [];
  const text = (answers.length > 0 ? composeSuggestionText(answers) : ctx.rawArgs).trim();
  if (!text) return refuse(tr(config, 'Please provide your suggestion text.'));
  const excluded = exclusionReason(ctx, text);
  if (excluded) return refuse(excluded);

  const channel = await guild.channels.fetch(cfg.channelId).catch(() => null);
  const isForum = channel?.type === ChannelType.GuildForum || channel?.type === ChannelType.GuildMedia;
  if (!channel || (!isForum && (!channel.isTextBased() || channel.isDMBased()))) {
    return refuse(tr(config, 'Configured suggestions channel is unavailable.'));
  }

  const record = {
    suggestionNumber: await allocateSuggestionNumber(guild.id),
    authorId: ctx.authorId,
    authorTag: ctx.authorTag,
    text,
    status: tr(config, 'Pending'),
    upvoters: [] as string[],
    downvoters: [] as string[],
    formFields: answers.map(({ label, answer }) => ({ label, answer })),
  };
  const rendered = await renderMessagePayload(
    cfg.newSuggestionMessage as MessagePayload,
    variablesFor(guild, record, member.displayAvatarURL())
  );
  const pings = suggestionPings(cfg);
  const message: OutgoingMessage = {
    ...withRows(withLine(rendered, pings.map((r) => `<@&${r}>`).join(' ')), suggestionRows(config, record)),
    allowedMentions: { parse: [], roles: pings },
    ...(files.length > 0 ? { files: files.map((f) => ({ attachment: f.url, name: f.name })) } : {}),
  };

  let messageId: string;
  let threadId: string | null = null;
  try {
    if (isForum) {
      const picked = answers.flatMap((a) => a.choices).map((c) => c.toLowerCase());
      const forum = channel as ForumChannel;
      const summary = (answers.find((a) => a.choices.length === 0 && a.answer)?.answer ?? text).replace(/\s+/g, ' ');
      const thread = await forum.threads.create({
        name: `#${record.suggestionNumber} ${summary}`.slice(0, 100),
        message: message as never,
        appliedTags: forum.availableTags
          .filter((tag) => picked.includes(tag.name.toLowerCase()))
          .slice(0, 5)
          .map((tag) => tag.id),
      });
      threadId = thread.id;
      messageId = thread.id;
    } else {
      messageId = (await (channel as TextChannel).send(message as never)).id;
    }
  } catch (err) {
    console.error(`[NightBot] Could not post a suggestion in guild ${guild.id}:`, err);
    return refuse(
      tr(config, "I couldn't post your suggestion. Please tell the staff to check my permissions in that channel.")
    );
  }

  await SuggestionModel.create({
    ...record,
    guildId: guild.id,
    channelId: channel.id,
    threadId,
    messageId,
    submissionStyle: ctx.suggestionForm ? 'modal' : 'slash',
    columnId: cfg.defaultBoardColumnId ?? null,
  });
  await ctx.reply({
    content: tr(config, 'Submitted Suggestion **#{suggestionNumber}** in <#{threadId}>!', {
      suggestionNumber: record.suggestionNumber,
      threadId: threadId ?? channel.id,
    }),
    ephemeral: true,
  });
}

type ReviewInteraction = ButtonInteraction | ModalMessageModalSubmitInteraction;

/** Carries out a review action: status, board column, and the message changes staff configured for it. */
export async function reviewSuggestion(
  interaction: ReviewInteraction,
  doc: SuggestionRecord,
  config: SuggestionSettings,
  actionId: string,
  reason: string
): Promise<void> {
  const guild = interaction.guild!;
  const cfg = config.suggestions;
  const action = cfg.actions.find((a) => a.id === actionId);
  if (!action) return;

  if (action.newStatus) doc.status = action.newStatus;
  doc.lastActionName = action.name;
  doc.reviewedBy = interaction.user.id;
  doc.reviewReason = reason;
  if (action.moveToColumnId) doc.columnId = action.moveToColumnId;
  await doc.save();

  const author = await guild.client.users.fetch(doc.authorId).catch(() => null);
  const variables: VariableContext = {
    ...variablesFor(guild, doc, author?.displayAvatarURL() ?? null),
    review: { reviewer: { id: interaction.user.id, username: interaction.user.username }, reason },
  };
  const own = action.message ? await renderMessagePayload(action.message, variables) : null;

  // Discord cannot turn a Components V2 message back into an ordinary one, so then it is posted below instead.
  const stuckInV2 = Boolean(interaction.message.flags?.has(MessageFlags.IsComponentsV2)) && own && !isV2(own);
  const replacesOriginal = action.messageMode === 'edit_original' && own && !stuckInV2;
  const original = replacesOriginal
    ? (own as OutgoingMessage)
    : withLine(
        await renderMessagePayload(cfg.newSuggestionMessage as MessagePayload, variables),
        tr(config, 'Suggestion **#{suggestionNumber}** status: **{status}** (updated by <@{user}>){reason}', {
          suggestionNumber: doc.suggestionNumber,
          status: doc.status,
          user: interaction.user.id,
          reason: reason ? tr(config, '\n**Reason:** {reason}', { reason }) : '',
        }),
        false
      );
  const updated = withRows(original, action.removeButtonsAfter ? [] : suggestionRows(config, doc));
  // Fields left out of an edit keep their old value, so what the new message lacks is cleared explicitly.
  const cleared = isV2(updated) ? {} : { content: updated.content ?? null, embeds: updated.embeds ?? [] };
  await interaction
    .update({ ...updated, ...cleared, allowedMentions: { parse: [] } } as never)
    .catch((err) => console.error('[NightBot] Could not update a suggestion message:', err));

  if (!own) return;
  if (action.messageMode === 'send_original' || (action.messageMode === 'edit_original' && stuckInV2)) {
    await interaction.message.reply(own as never).catch(() => null);
  } else if (action.messageMode === 'send_channel' && action.targetChannelId) {
    const target = await guild.channels.fetch(action.targetChannelId).catch(() => null);
    if (target?.isTextBased() && !target.isDMBased()) await target.send(own as never).catch(() => null);
  }
}

async function mayReview(interaction: ReviewInteraction, cfg: SuggestionsConfig, actionId: string): Promise<boolean> {
  const member = await interaction.guild!.members.fetch(interaction.user.id).catch(() => null);
  if (!member) return false;
  if (isMemberAdmin(member) || cfg.managerRoles.some((r) => member.roles.cache.has(r))) return true;
  const button = cfg.reviewButtons.find((b) => b.actionId === actionId || b.id === actionId);
  return Boolean(button?.allowedRoles?.some((r) => member.roles.cache.has(r)));
}

function privately(interaction: ReviewInteraction, content: string) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => null);
}

export async function handleSuggestionInteraction(interaction: ButtonInteraction): Promise<void> {
  if (!interaction.guild) return;
  const [kind, rawNumber, actionId = ''] = interaction.customId.split(':');
  const config = await getGuildConfig(interaction.guild.id);
  const doc = await SuggestionModel.findOne({ guildId: interaction.guild.id, suggestionNumber: Number(rawNumber) });
  if (!doc) return void (await privately(interaction, tr(config, 'Suggestion not found.')));
  const cfg = config.suggestions;

  if (kind === 'nb_sug_up' || kind === 'nb_sug_down') {
    const uid = interaction.user.id;
    const toggle = (list: string[]) => (list.includes(uid) ? list.filter((id) => id !== uid) : [...list, uid]);
    const without = (list: string[]) => list.filter((id) => id !== uid);
    if (kind === 'nb_sug_up') {
      doc.upvoters = toggle(doc.upvoters);
      doc.downvoters = without(doc.downvoters);
    } else {
      doc.downvoters = toggle(doc.downvoters);
      doc.upvoters = without(doc.upvoters);
    }
    await doc.save();
    const components = relabelButtons(
      interaction.message.components.map((c) => c.toJSON() as unknown as RawComponent),
      {
        [`nb_sug_up:${doc.suggestionNumber}`]: voteLabel(cfg.upvoteButton, tr(config, 'Upvote'), doc.upvoters.length),
        [`nb_sug_down:${doc.suggestionNumber}`]: voteLabel(
          cfg.downvoteButton,
          tr(config, 'Downvote'),
          doc.downvoters.length
        ),
      }
    );
    await interaction.update({ components: components as never }).catch(() => null);
    return;
  }

  if (kind !== 'nb_sug_act') return;
  if (!(await mayReview(interaction, cfg, actionId))) {
    return void (await privately(interaction, tr(config, 'You do not have permission to review suggestions.')));
  }
  const action = cfg.actions.find((a) => a.id === actionId);
  if (!action)
    return void (await privately(interaction, tr(config, 'This button has no action. Set one on the dashboard.')));
  if (action.askReason) {
    const form = buildModal(`${REASON_PREFIX}:${doc.suggestionNumber}:${actionId}`, action.name, [reasonField(config)]);
    await interaction.showModal(form);
    return;
  }
  await reviewSuggestion(interaction, doc, config, actionId, '');
}

export const isSuggestionForm = (customId: string) => customId === FORM_ID;
export const isSuggestionReason = (customId: string) => customId.startsWith(`${REASON_PREFIX}:`);

export async function handleSuggestionReason(interaction: ModalSubmitInteraction): Promise<void> {
  if (!interaction.guild || !interaction.isFromMessage()) return;
  const [, rawNumber, actionId = ''] = interaction.customId.split(':');
  const doc = await SuggestionModel.findOne({ guildId: interaction.guild.id, suggestionNumber: Number(rawNumber) });
  const config = await getGuildConfig(interaction.guild.id);
  // Checked again: roles may have changed while the form was open.
  if (!doc || !(await mayReview(interaction, config.suggestions, actionId))) {
    return void (await privately(interaction, tr(config, 'You can no longer review this suggestion.')));
  }
  const reason = readModal([reasonField(config)], interaction.fields).answers[0]!.answer;
  await reviewSuggestion(interaction, doc, config, actionId, reason);
}
