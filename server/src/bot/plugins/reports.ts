import type { ReportConfig } from '@nightbot/shared';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  PermissionFlagsBits,
  type ButtonInteraction,
  type ModalBuilder,
  type ModalSubmitInteraction,
  type TextChannel,
} from 'discord.js';
import { ReportModel } from '../../db/models/Community.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { markOwnDeletion } from '../../services/ownDeletions.js';
import { buildNightEmbed, parseSnowflake, type UnifiedCommandContext } from '../commands/helpers.js';
import { buildModal, readModal, type ModalField } from '../modalForm.js';

export function evaluateReportThreshold(params: {
  distinctReporterCount: number;
  requireMultipleReports: boolean;
  queueThreshold: number;
  autoDeleteEnabled: boolean;
  autoDeleteThreshold: number;
}): { shouldQueue: boolean; shouldAutoDelete: boolean } {
  const shouldQueue = params.requireMultipleReports
    ? params.distinctReporterCount >= Math.max(1, params.queueThreshold)
    : params.distinctReporterCount >= 1;
  const shouldAutoDelete =
    params.autoDeleteEnabled && params.distinctReporterCount >= Math.max(1, params.autoDeleteThreshold);
  return { shouldQueue, shouldAutoDelete };
}

export type ReportKind = 'message' | 'user';

const MAX_REASON = 500;
const ANONYMOUS_OPTION = 'Report anonymously';

/** Free text is accepted when staff allow it, and always when they set no preset reasons. */
function reasonRules(kind: ReportKind, cfg: ReportConfig): { presets: string[]; customAllowed: boolean } {
  const presets = kind === 'message' ? cfg.messageReasons : cfg.userReasons;
  const allowed = kind === 'message' ? cfg.allowCustomMessageReason : cfg.allowCustomUserReason;
  return { presets, customAllowed: allowed || presets.length === 0 };
}

export function resolveReportReason(
  kind: ReportKind,
  given: { preset?: string; text: string },
  cfg: ReportConfig
): { reason: string } | { error: string } {
  const { presets, customAllowed } = reasonRules(kind, cfg);
  const text = given.text.trim().slice(0, MAX_REASON);
  const findPreset = (value: string) => presets.find((p) => p.toLowerCase() === value.toLowerCase());

  const picked = given.preset ? findPreset(given.preset) : undefined;
  if (picked) return { reason: text && customAllowed ? `${picked}: ${text}` : picked };
  if (!text)
    return cfg.askReason ? { error: 'Please give a reason for your report.' } : { reason: 'No reason provided' };
  const typedPreset = findPreset(text);
  if (typedPreset) return { reason: typedPreset };
  if (customAllowed) return { reason: text };
  return { error: `Please use one of these reasons: ${presets.map((p) => `\`${p}\``).join(', ')}`.slice(0, 1900) };
}

/** A right-click report has nowhere to type, so it needs the form to ask anything. */
export function needsReportForm(cfg: ReportConfig): boolean {
  return cfg.askReason || cfg.allowAnonymous;
}

export function reportFormFields(kind: ReportKind, cfg: ReportConfig): ModalField[] {
  const { presets, customAllowed } = reasonRules(kind, cfg);
  const fields: ModalField[] = [];
  if (presets.length > 0) {
    fields.push({
      id: 'preset',
      type: 'dropdown',
      label: 'Reason',
      options: presets.slice(0, 25),
      required: cfg.askReason && !customAllowed,
    });
  }
  if (customAllowed) {
    fields.push({
      id: 'details',
      type: 'paragraph',
      label: presets.length > 0 ? 'More details' : 'Reason',
      required: cfg.askReason && presets.length === 0,
    });
  }
  if (cfg.allowAnonymous) {
    fields.push({ id: 'anonymous', type: 'checkbox', label: 'Privacy', options: [ANONYMOUS_OPTION], required: false });
  }
  return fields;
}

const FORM_PREFIX = 'nb_rep_form';

export const isReportForm = (customId: string) => customId.startsWith(`${FORM_PREFIX}:`);

export function buildReportForm(
  kind: ReportKind,
  targetId: string,
  channelId: string,
  cfg: ReportConfig
): ModalBuilder {
  const title = kind === 'message' ? 'Report Message' : 'Report Member';
  return buildModal(`${FORM_PREFIX}:${kind}:${targetId}:${channelId}`, title, reportFormFields(kind, cfg));
}

/** Turns a submitted form back into what `/report` would have received. */
export function readReportForm(interaction: ModalSubmitInteraction, cfg: ReportConfig) {
  const [, rawKind, targetId, channelId] = interaction.customId.split(':');
  const kind: ReportKind = rawKind === 'user' ? 'user' : 'message';
  const fields = reportFormFields(kind, cfg);
  const { answers } = readModal(fields, interaction.fields);
  const answer = (id: string) => answers[fields.findIndex((f) => f.id === id)]?.answer ?? '';
  const target =
    kind === 'message' ? `https://discord.com/channels/${interaction.guildId}/${channelId}/${targetId}` : targetId;
  return {
    args: [kind, target ?? ''],
    reportForm: { preset: answer('preset'), text: answer('details') },
    anonymous: answer('anonymous') === ANONYMOUS_OPTION,
  };
}

interface ReportTarget {
  type: ReportKind;
  id: string;
  channelId: string;
  /** The reported member, or the author of the reported message. */
  memberId: string;
  excerpt: string;
  url: string | null;
}

async function findReportTarget(ctx: UnifiedCommandContext): Promise<ReportTarget | { error: string }> {
  const { args, guild } = ctx;
  const sub = args[0]?.toLowerCase();
  const raw = sub === 'message' || sub === 'user' ? args[1] : args[0];
  const link = /channels\/\d+\/(\d+)\/(\d+)/.exec(raw ?? '');

  if (sub !== 'message' && !link) {
    const id = parseSnowflake(raw);
    if (!id) return { error: 'Provide a valid user mention/ID or message link to report.' };
    return { type: 'user', id, channelId: ctx.channelId, memberId: id, excerpt: '', url: null };
  }

  const id = link ? link[2]! : parseSnowflake(raw);
  if (!id) return { error: 'Provide a valid user mention/ID or message link to report.' };
  const channelId = link ? link[1]! : ctx.channelId;
  const notFound = { error: "I can't find that message. Copy its link and try again." };

  const channel = await guild.channels.fetch(channelId).catch(() => null);
  // Members can only report what they can see themselves.
  if (!channel?.isTextBased() || !channel.permissionsFor(ctx.member)?.has(PermissionFlagsBits.ViewChannel)) {
    return notFound;
  }
  const message = await channel.messages.fetch(id).catch(() => null);
  if (!message) return notFound;
  return {
    type: 'message',
    id,
    channelId,
    memberId: message.author.id,
    excerpt: message.content.slice(0, 500),
    url: message.url,
  };
}

export async function handleReportSubmission(ctx: UnifiedCommandContext): Promise<void> {
  const { config, guild, member } = ctx;
  const refuse = (content: string) => ctx.reply({ content, ephemeral: true });

  if (!config.enabledPlugins?.report) return refuse('The Report plugin is disabled on this server.');
  const cfg = config.report;
  if (cfg.blockedRoles.some((r) => member.roles.cache.has(r)))
    return refuse('You are blocked from submitting reports.');
  const anonymous = Boolean(ctx.anonymous);
  if (anonymous && !cfg.allowAnonymous) return refuse('Anonymous reports are not allowed on this server.');

  const target = await findReportTarget(ctx);
  if ('error' in target) return refuse(target.error);

  const skip = ['message', 'user'].includes(ctx.args[0]?.toLowerCase() ?? '') ? 2 : 1;
  const resolved = resolveReportReason(target.type, ctx.reportForm ?? { text: ctx.args.slice(skip).join(' ') }, cfg);
  if ('error' in resolved) return refuse(resolved.error);
  const { reason } = resolved;

  if (cfg.exemptRoles.length > 0) {
    const reported = await guild.members.fetch(target.memberId).catch(() => null);
    if (reported && cfg.exemptRoles.some((r) => reported.roles.cache.has(r))) {
      return refuse('This member cannot be reported. Please contact the staff directly.');
    }
  }

  let doc = await ReportModel.findOne({
    guildId: guild.id,
    targetType: target.type,
    targetId: target.id,
    status: 'queued',
  });
  const reporters: Array<{ userId?: string | null }> = doc?.reporters ?? [];
  if (reporters.some((r) => r.userId === ctx.authorId)) {
    return refuse('You already reported this. Staff will look at it.');
  }
  // One report per message makes no sense when staff wait for several reports, so that setting wins.
  const waitsForSeveral = cfg.requireMultipleReports || cfg.autoDeleteEnabled;
  if (
    target.type === 'message' &&
    reporters.length > 0 &&
    !(cfg.allowMultipleUsersOnSameMessage ?? true) &&
    !waitsForSeveral
  ) {
    return refuse('This message was already reported. Staff will look at it.');
  }

  doc ??= await ReportModel.create({
    guildId: guild.id,
    targetType: target.type,
    targetId: target.id,
    channelId: target.channelId,
    messageId: target.type === 'message' ? target.id : null,
    messageExcerpt: target.excerpt,
    reporters: [],
  });
  doc.reporters.push({ userId: ctx.authorId, reason, anonymous, createdAt: new Date() });

  const due = evaluateReportThreshold({
    distinctReporterCount: doc.reporters.length,
    requireMultipleReports: cfg.requireMultipleReports,
    queueThreshold: cfg.requiredReportCount,
    autoDeleteEnabled: cfg.autoDeleteEnabled,
    autoDeleteThreshold: cfg.autoDeleteThreshold,
  });

  if (due.shouldAutoDelete && target.type === 'message' && !doc.autoDeleted) {
    const ch = await guild.channels.fetch(target.channelId).catch(() => null);
    if (ch?.isTextBased() && !ch.isDMBased()) {
      markOwnDeletion(target.id);
      await (ch as TextChannel).messages.delete(target.id).catch(() => null);
      doc.autoDeleted = true;
    }
  }

  if (due.shouldQueue && cfg.queueChannelId) {
    const queueCh = await guild.channels.fetch(cfg.queueChannelId).catch(() => null);
    if (queueCh?.isTextBased() && !queueCh.isDMBased()) {
      const lines = [
        target.type === 'user'
          ? `**Member:** <@${target.id}>`
          : `**Message by:** <@${target.memberId}> in <#${target.channelId}>${target.url ? ` ([jump](${target.url}))` : ''}`,
        target.excerpt && `**Content:** ${target.excerpt}`,
        doc.autoDeleted && '**The message was deleted automatically.**',
        `**Reports:** ${doc.reporters.length}`,
        `**Latest reporter:** ${anonymous ? 'Anonymous' : `<@${ctx.authorId}>`}`,
        `**Latest reason:** ${reason}`,
      ];
      const embed = buildNightEmbed(
        `Report Queue (#${String(doc._id).slice(-5)})`,
        lines.filter(Boolean).join('\n'),
        '#f31260'
      );
      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`nb_rep_resolve:${doc._id}`).setLabel('Resolve').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`nb_rep_discard:${doc._id}`).setLabel('Discard').setStyle(ButtonStyle.Secondary)
      );
      if (doc.queueMessageId) {
        const existing = await (queueCh as TextChannel).messages.fetch(doc.queueMessageId).catch(() => null);
        if (existing) await existing.edit({ embeds: [embed], components: [row] }).catch(() => null);
      } else {
        const notify = cfg.notifyRoles.map((r) => `<@&${r}>`).join(' ');
        const sent = await (queueCh as TextChannel)
          .send({
            content: notify || undefined,
            embeds: [embed],
            components: [row],
            allowedMentions: { roles: cfg.notifyRoles },
          })
          .catch(() => null);
        if (sent) doc.queueMessageId = sent.id;
      }
    }
  }

  await doc.save();
  await ctx.reply({ content: 'Your report was sent to the staff. Thank you!', ephemeral: true });
}

export async function handleReportInteraction(interaction: ButtonInteraction): Promise<void> {
  if (!interaction.guild) return;
  const [action, reportId] = interaction.customId.split(':');
  const doc = await ReportModel.findById(reportId);
  if (!doc) {
    await interaction.reply({ content: 'Report no longer exists.', flags: MessageFlags.Ephemeral }).catch(() => null);
    return;
  }
  doc.status = action === 'nb_rep_resolve' ? 'resolved' : 'discarded';
  doc.resolvedBy = interaction.user.id;
  await doc.save();

  const cfg = await getGuildConfig(interaction.guild.id);
  if (cfg.report.notifyReportersOnReview) {
    for (const r of doc.reporters) {
      if (!r.userId || r.anonymous) continue;
      const u = await interaction.client.users.fetch(r.userId).catch(() => null);
      if (u) {
        await u
          .send(`Your report in **${interaction.guild.name}** has been marked **${doc.status}** by staff.`)
          .catch(() => null);
      }
    }
  }

  await interaction
    .update({
      components: [],
      content: `Report **${doc.status.toUpperCase()}** by <@${interaction.user.id}>.`,
    })
    .catch(() => null);
}
