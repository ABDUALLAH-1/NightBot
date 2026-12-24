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
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { ReportModel } from '../../db/models/Community.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { markOwnDeletion } from '../../services/ownDeletions.js';
import { buildNightEmbed, parseSnowflake, type UnifiedCommandContext } from '../commands/helpers.js';
import { buildModal, readModal, type ModalField } from '../modalForm.js';
import { tr, trText, type Text } from '../../i18n/index.js';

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
type ReportSettings = Pick<GuildConfigDoc, 'core' | 'report'>;

const MAX_REASON = 500;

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
): { reason: string | null } | { error: Text } {
  const { presets, customAllowed } = reasonRules(kind, cfg);
  const text = given.text.trim().slice(0, MAX_REASON);
  const findPreset = (value: string) => presets.find((p) => p.toLowerCase() === value.toLowerCase());

  const picked = given.preset ? findPreset(given.preset) : undefined;
  if (picked) return { reason: text && customAllowed ? `${picked}: ${text}` : picked };
  if (!text) return cfg.askReason ? { error: { text: 'Please give a reason for your report.' } } : { reason: null };
  const typedPreset = findPreset(text);
  if (typedPreset) return { reason: typedPreset };
  if (customAllowed) return { reason: text };
  const reasons = presets
    .map((p) => `\`${p}\``)
    .join(', ')
    .slice(0, 1800);
  return { error: { text: 'Please use one of these reasons: {reasons}', vars: { reasons } } };
}

/** A right-click report has nowhere to type, so it needs the form to ask anything. */
export function needsReportForm(cfg: ReportConfig): boolean {
  return cfg.askReason || cfg.allowAnonymous;
}

export function reportFormFields(kind: ReportKind, config: ReportSettings): ModalField[] {
  const cfg = config.report;
  const { presets, customAllowed } = reasonRules(kind, cfg);
  const fields: ModalField[] = [];
  if (presets.length > 0) {
    fields.push({
      id: 'preset',
      type: 'dropdown',
      label: tr(config, 'Reason'),
      options: presets.slice(0, 25),
      required: cfg.askReason && !customAllowed,
    });
  }
  if (customAllowed) {
    fields.push({
      id: 'details',
      type: 'paragraph',
      label: presets.length > 0 ? tr(config, 'More details') : tr(config, 'Reason'),
      required: cfg.askReason && presets.length === 0,
    });
  }
  if (cfg.allowAnonymous) {
    fields.push({
      id: 'anonymous',
      type: 'checkbox',
      label: tr(config, 'Privacy'),
      options: [tr(config, 'Report anonymously')],
      required: false,
    });
  }
  return fields;
}

const FORM_PREFIX = 'nb_rep_form';

export const isReportForm = (customId: string) => customId.startsWith(`${FORM_PREFIX}:`);

export function buildReportForm(
  kind: ReportKind,
  targetId: string,
  channelId: string,
  config: ReportSettings
): ModalBuilder {
  const title = kind === 'message' ? tr(config, 'Report Message') : tr(config, 'Report Member');
  return buildModal(`${FORM_PREFIX}:${kind}:${targetId}:${channelId}`, title, reportFormFields(kind, config));
}

/** Turns a submitted form back into what `/report` would have received. */
export function readReportForm(interaction: ModalSubmitInteraction, config: ReportSettings) {
  const [, rawKind, targetId, channelId] = interaction.customId.split(':');
  const kind: ReportKind = rawKind === 'user' ? 'user' : 'message';
  const fields = reportFormFields(kind, config);
  const { answers } = readModal(fields, interaction.fields);
  const answer = (id: string) => answers[fields.findIndex((f) => f.id === id)]?.answer ?? '';
  const target =
    kind === 'message' ? `https://discord.com/channels/${interaction.guildId}/${channelId}/${targetId}` : targetId;
  return {
    args: [kind, target ?? ''],
    reportForm: { preset: answer('preset'), text: answer('details') },
    anonymous: answer('anonymous') !== '',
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
  const { args, guild, config } = ctx;
  const sub = args[0]?.toLowerCase();
  const raw = sub === 'message' || sub === 'user' ? args[1] : args[0];
  const link = /channels\/\d+\/(\d+)\/(\d+)/.exec(raw ?? '');

  if (sub !== 'message' && !link) {
    const id = parseSnowflake(raw);
    if (!id) return { error: tr(config, 'Provide a valid user mention/ID or message link to report.') };
    return { type: 'user', id, channelId: ctx.channelId, memberId: id, excerpt: '', url: null };
  }

  const id = link ? link[2]! : parseSnowflake(raw);
  if (!id) return { error: tr(config, 'Provide a valid user mention/ID or message link to report.') };
  const channelId = link ? link[1]! : ctx.channelId;
  const notFound = { error: tr(config, "I can't find that message. Copy its link and try again.") };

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

  if (!config.enabledPlugins?.report) return refuse(tr(config, 'The Report plugin is disabled on this server.'));
  const cfg = config.report;
  if (cfg.blockedRoles.some((r) => member.roles.cache.has(r)))
    return refuse(tr(config, 'You are blocked from submitting reports.'));
  const anonymous = Boolean(ctx.anonymous);
  if (anonymous && !cfg.allowAnonymous) return refuse(tr(config, 'Anonymous reports are not allowed on this server.'));

  const target = await findReportTarget(ctx);
  if ('error' in target) return refuse(target.error);

  const skip = ['message', 'user'].includes(ctx.args[0]?.toLowerCase() ?? '') ? 2 : 1;
  const resolved = resolveReportReason(target.type, ctx.reportForm ?? { text: ctx.args.slice(skip).join(' ') }, cfg);
  if ('error' in resolved) return refuse(trText(config, resolved.error));
  const reason = resolved.reason ?? tr(config, 'No reason provided');

  if (cfg.exemptRoles.length > 0) {
    const reported = await guild.members.fetch(target.memberId).catch(() => null);
    if (reported && cfg.exemptRoles.some((r) => reported.roles.cache.has(r))) {
      return refuse(tr(config, 'This member cannot be reported. Please contact the staff directly.'));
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
    return refuse(tr(config, 'You already reported this. Staff will look at it.'));
  }
  // One report per message makes no sense when staff wait for several reports, so that setting wins.
  const waitsForSeveral = cfg.requireMultipleReports || cfg.autoDeleteEnabled;
  if (
    target.type === 'message' &&
    reporters.length > 0 &&
    !(cfg.allowMultipleUsersOnSameMessage ?? true) &&
    !waitsForSeveral
  ) {
    return refuse(tr(config, 'This message was already reported. Staff will look at it.'));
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
          ? tr(config, '**Member:** <@{target}>', { target: target.id })
          : tr(config, '**Message by:** <@{memberId}> in <#{channelId}>{link}', {
              memberId: target.memberId,
              channelId: target.channelId,
              link: target.url ? tr(config, ' ([jump]({url}))', { url: target.url }) : '',
            }),
        target.excerpt && tr(config, '**Content:** {excerpt}', { excerpt: target.excerpt }),
        doc.autoDeleted && tr(config, '**The message was deleted automatically.**'),
        tr(config, '**Reports:** {count}', { count: doc.reporters.length }),
        tr(config, '**Latest reporter:** {reporter}', {
          reporter: anonymous ? tr(config, 'Anonymous') : `<@${ctx.authorId}>`,
        }),
        tr(config, '**Latest reason:** {reason}', { reason }),
      ];
      const embed = buildNightEmbed(
        tr(config, 'Report Queue (#{id})', { id: String(doc._id).slice(-5) }),
        lines.filter(Boolean).join('\n'),
        '#f31260'
      );
      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`nb_rep_resolve:${doc._id}`)
          .setLabel(tr(config, 'Resolve'))
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`nb_rep_discard:${doc._id}`)
          .setLabel(tr(config, 'Discard'))
          .setStyle(ButtonStyle.Secondary)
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
  await ctx.reply({ content: tr(config, 'Your report was sent to the staff. Thank you!'), ephemeral: true });
}

export async function handleReportInteraction(interaction: ButtonInteraction): Promise<void> {
  if (!interaction.guild) return;
  const cfg = await getGuildConfig(interaction.guild.id);
  const [action, reportId] = interaction.customId.split(':');
  const doc = await ReportModel.findById(reportId);
  if (!doc) {
    await interaction
      .reply({ content: tr(cfg, 'Report no longer exists.'), flags: MessageFlags.Ephemeral })
      .catch(() => null);
    return;
  }
  const resolved = action === 'nb_rep_resolve';
  doc.status = resolved ? 'resolved' : 'discarded';
  doc.resolvedBy = interaction.user.id;
  await doc.save();

  if (cfg.report.notifyReportersOnReview) {
    for (const r of doc.reporters) {
      if (!r.userId || r.anonymous) continue;
      const u = await interaction.client.users.fetch(r.userId).catch(() => null);
      if (u) {
        await u
          .send(
            tr(cfg, 'Your report in **{name}** has been marked **{status}** by staff.', {
              name: interaction.guild.name,
              status: tr(cfg, resolved ? 'resolved' : 'discarded'),
            })
          )
          .catch(() => null);
      }
    }
  }

  await interaction
    .update({
      components: [],
      content: tr(cfg, 'Report **{status}** by <@{user}>.', {
        status: tr(cfg, resolved ? 'resolved' : 'discarded'),
        user: interaction.user.id,
      }),
    })
    .catch(() => null);
}
