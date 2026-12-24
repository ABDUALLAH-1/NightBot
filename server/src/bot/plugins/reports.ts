import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  type ButtonInteraction,
  type TextChannel,
} from 'discord.js';
import { ReportModel } from '../../db/models/Community.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { markOwnDeletion } from '../../services/ownDeletions.js';
import { buildNightEmbed, parseSnowflake, type UnifiedCommandContext } from '../commands/helpers.js';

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

export async function handleReportSubmission(ctx: UnifiedCommandContext): Promise<void> {
  const { args, config, guild, member } = ctx;
  if (!config.enabledPlugins?.report) {
    await ctx.reply({ content: 'The Report plugin is disabled on this server.', ephemeral: true });
    return;
  }
  const repCfg = config.report;
  if (repCfg.blockedRoles.some((r) => member.roles.cache.has(r))) {
    await ctx.reply({ content: 'You are blocked from submitting reports.', ephemeral: true });
    return;
  }

  const sub =
    args[0]?.toLowerCase() === 'message' || args[0]?.toLowerCase() === 'user' ? args[0].toLowerCase() : 'user';
  const targetArg = sub === 'message' || sub === 'user' ? args[1] : args[0];
  const reason =
    args
      .slice(sub === 'message' || sub === 'user' ? 2 : 1)
      .join(' ')
      .trim() || 'No reason provided';

  const msgUrlMatch = /channels\/\d+\/(\d+)\/(\d+)/.exec(targetArg ?? '');
  const targetType: 'message' | 'user' = sub === 'message' || msgUrlMatch ? 'message' : 'user';
  const targetId = msgUrlMatch ? msgUrlMatch[2] : parseSnowflake(targetArg);
  const msgChannelId = msgUrlMatch ? msgUrlMatch[1] : ctx.channelId;

  if (!targetId) {
    await ctx.reply({ content: 'Provide a valid user mention/ID or message link to report.', ephemeral: true });
    return;
  }

  let reportDoc = await ReportModel.findOne({
    guildId: guild.id,
    targetType,
    targetId,
    status: 'queued',
  });

  if (!reportDoc) {
    reportDoc = await ReportModel.create({
      guildId: guild.id,
      targetType,
      targetId,
      channelId: msgChannelId,
      messageId: targetType === 'message' ? targetId : null,
      reporters: [],
    });
  }

  const already = reportDoc.reporters.some((r: { userId?: string | null }) => r.userId === ctx.authorId);
  if (!already) {
    reportDoc.reporters.push({
      userId: ctx.authorId,
      reason,
      anonymous: false,
      createdAt: new Date(),
    });
  }

  const evalRes = evaluateReportThreshold({
    distinctReporterCount: reportDoc.reporters.length,
    requireMultipleReports: repCfg.requireMultipleReports,
    queueThreshold: repCfg.requiredReportCount,
    autoDeleteEnabled: repCfg.autoDeleteEnabled,
    autoDeleteThreshold: repCfg.autoDeleteThreshold,
  });

  if (evalRes.shouldAutoDelete && targetType === 'message' && !reportDoc.autoDeleted) {
    const ch = await guild.channels.fetch(msgChannelId).catch(() => null);
    if (ch && ch.isTextBased() && !ch.isDMBased()) {
      markOwnDeletion(targetId);
      await (ch as TextChannel).messages.delete(targetId).catch(() => null);
      reportDoc.autoDeleted = true;
    }
  }

  if (evalRes.shouldQueue && repCfg.queueChannelId) {
    const queueCh = await guild.channels.fetch(repCfg.queueChannelId).catch(() => null);
    if (queueCh && queueCh.isTextBased() && !queueCh.isDMBased()) {
      const embed = buildNightEmbed(
        `Report Queue (#${String(reportDoc._id).slice(-5)})`,
        `**Type:** ${targetType.toUpperCase()}\n**Target:** ${targetType === 'user' ? `<@${targetId}>` : `Message \`${targetId}\` in <#${msgChannelId}>`}\n**Total Reporters:** ${reportDoc.reporters.length}\n**Latest Reason:** ${reason}`,
        '#f31260'
      );
      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`nb_rep_resolve:${reportDoc._id}`)
          .setLabel('Resolve')
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`nb_rep_discard:${reportDoc._id}`)
          .setLabel('Discard')
          .setStyle(ButtonStyle.Secondary)
      );
      if (reportDoc.queueMessageId) {
        const existingMsg = await (queueCh as TextChannel).messages.fetch(reportDoc.queueMessageId).catch(() => null);
        if (existingMsg) await existingMsg.edit({ embeds: [embed], components: [row] }).catch(() => null);
      } else {
        const notify = repCfg.notifyRoles.map((r) => `<@&${r}>`).join(' ');
        const sent = await (queueCh as TextChannel)
          .send({ content: notify || undefined, embeds: [embed], components: [row] })
          .catch(() => null);
        if (sent) reportDoc.queueMessageId = sent.id;
      }
    }
  }

  await reportDoc.save();
  await ctx.reply({ content: 'Your report has been recorded safely. Thank you!', ephemeral: true });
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
