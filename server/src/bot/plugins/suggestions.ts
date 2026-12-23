import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  type ButtonInteraction,
  type TextChannel,
} from 'discord.js';
import type { ButtonStyleName, MessagePayload } from '@nightbot/shared';
import { SuggestionColumnModel, SuggestionModel } from '../../db/models/Community.js';
import { allocateSuggestionNumber } from '../../db/models/GuildConfig.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { renderMessagePayload } from '../../services/messageRenderer.js';
import { type UnifiedCommandContext } from '../commands/helpers.js';

function toDiscordButtonStyle(style: ButtonStyleName): ButtonStyle {
  if (style === 'grey') return ButtonStyle.Secondary;
  if (style === 'green') return ButtonStyle.Success;
  if (style === 'red') return ButtonStyle.Danger;
  if (style === 'link') return ButtonStyle.Link;
  return ButtonStyle.Primary;
}

export async function handleSuggestionSubmission(ctx: UnifiedCommandContext): Promise<void> {
  const { config, guild, member, rawArgs } = ctx;
  if (!config.enabledPlugins?.suggestions) {
    await ctx.reply('Suggestions plugin is not enabled on this server.');
    return;
  }
  const sugCfg = config.suggestions;
  if (!sugCfg.channelId) {
    await ctx.reply('Suggestions channel has not been configured on the dashboard.');
    return;
  }
  const text = rawArgs.trim();
  if (!text) {
    await ctx.reply('Please provide your suggestion text.');
    return;
  }

  // Exclusions checks
  if (sugCfg.exclusions.ignoredChannels.includes(ctx.channelId)) return;
  if (sugCfg.exclusions.ignoredUsers.includes(ctx.authorId)) return;
  if (sugCfg.exclusions.ignoredRoles.some((r) => member.roles.cache.has(r))) return;

  const lower = text.toLowerCase();
  const blockedPhrase = sugCfg.exclusions.excludedPhrases.find((p) => lower.includes(p.toLowerCase()));
  if (blockedPhrase) {
    await ctx.reply({
      content: sugCfg.exclusions.showMatchedPhrases
        ? `Your suggestion contains a restricted phrase: \`${blockedPhrase}\`.`
        : 'Your suggestion contains restricted wording and could not be posted.',
      ephemeral: true,
    });
    return;
  }

  const ch = await guild.channels.fetch(sugCfg.channelId).catch(() => null);
  if (!ch || !ch.isTextBased() || ch.isDMBased()) {
    await ctx.reply('Configured suggestions channel is unavailable.');
    return;
  }

  const sugNumber = await allocateSuggestionNumber(guild.id);
  const rendered = await renderMessagePayload(sugCfg.newSuggestionMessage as MessagePayload, {
    scope: 'suggestions',
    guild: { id: guild.id, name: guild.name, memberCount: guild.memberCount },
    user: { id: ctx.authorId, username: ctx.authorTag, avatarURL: member.displayAvatarURL() },
    suggestion: {
      number: sugNumber,
      text,
      status: 'Pending',
      upvotes: 0,
      downvotes: 0,
    },
  });

  const components: ActionRowBuilder<ButtonBuilder>[] = [];
  if (sugCfg.allowMemberVoting) {
    const upBtn = new ButtonBuilder()
      .setCustomId(`nb_sug_up:${sugNumber}`)
      .setLabel(`${sugCfg.upvoteButton.label || 'Upvote'} (0)`)
      .setStyle(toDiscordButtonStyle(sugCfg.upvoteButton.style));
    if (sugCfg.upvoteButton.emoji) upBtn.setEmoji(sugCfg.upvoteButton.emoji);

    const downBtn = new ButtonBuilder()
      .setCustomId(`nb_sug_down:${sugNumber}`)
      .setLabel(`${sugCfg.downvoteButton.label || 'Downvote'} (0)`)
      .setStyle(toDiscordButtonStyle(sugCfg.downvoteButton.style));
    if (sugCfg.downvoteButton.emoji) downBtn.setEmoji(sugCfg.downvoteButton.emoji);

    components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(upBtn, downBtn));
  }

  if (sugCfg.reviewButtons.length > 0) {
    const revRow = new ActionRowBuilder<ButtonBuilder>();
    for (const rb of sugCfg.reviewButtons.slice(0, 5)) {
      const btn = new ButtonBuilder().setLabel(rb.label);
      if (rb.emoji) btn.setEmoji(rb.emoji);
      if (rb.style === 'link' && rb.linkUrl) {
        btn.setStyle(ButtonStyle.Link).setURL(rb.linkUrl);
      } else {
        btn.setStyle(toDiscordButtonStyle(rb.style)).setCustomId(`nb_sug_act:${sugNumber}:${rb.actionId || rb.id}`);
      }
      revRow.addComponents(btn);
    }
    components.push(revRow);
  }

  const sent = await (ch as TextChannel).send({
    ...rendered,
    components: components.length > 0 ? components : rendered.components,
  });

  await SuggestionModel.create({
    guildId: guild.id,
    suggestionNumber: sugNumber,
    authorId: ctx.authorId,
    authorTag: ctx.authorTag,
    channelId: ch.id,
    messageId: sent.id,
    text,
    status: 'Pending',
    columnId: sugCfg.defaultBoardColumnId ?? null,
    upvoters: [],
    downvoters: [],
  });

  await ctx.reply({ content: `Submitted Suggestion **#${sugNumber}** in <#${ch.id}>!`, ephemeral: true });
}

export async function handleSuggestionInteraction(interaction: ButtonInteraction): Promise<void> {
  if (!interaction.guild) return;
  const parts = interaction.customId.split(':');
  const kind = parts[0];
  const sugNumber = Number(parts[1]);

  const doc = await SuggestionModel.findOne({ guildId: interaction.guild.id, suggestionNumber: sugNumber });
  if (!doc) {
    await interaction.reply({ content: 'Suggestion not found.', flags: MessageFlags.Ephemeral }).catch(() => null);
    return;
  }
  const cfg = await getGuildConfig(interaction.guild.id);

  if (kind === 'nb_sug_up' || kind === 'nb_sug_down') {
    const uid = interaction.user.id;
    const isUp = kind === 'nb_sug_up';
    if (isUp) {
      doc.downvoters = doc.downvoters.filter((id: string) => id !== uid);
      doc.upvoters = doc.upvoters.includes(uid)
        ? doc.upvoters.filter((id: string) => id !== uid)
        : [...doc.upvoters, uid];
    } else {
      doc.upvoters = doc.upvoters.filter((id: string) => id !== uid);
      doc.downvoters = doc.downvoters.includes(uid)
        ? doc.downvoters.filter((id: string) => id !== uid)
        : [...doc.downvoters, uid];
    }
    await doc.save();

    const rows = interaction.message.components.map((row) => ActionRowBuilder.from(row as never));
    if (rows[0]) {
      const comps = rows[0].components as ButtonBuilder[];
      if (comps[0]) comps[0].setLabel(`${cfg.suggestions.upvoteButton.label || 'Upvote'} (${doc.upvoters.length})`);
      if (comps[1])
        comps[1].setLabel(`${cfg.suggestions.downvoteButton.label || 'Downvote'} (${doc.downvoters.length})`);
    }
    await interaction.update({ components: rows as never }).catch(() => null);
    return;
  }

  if (kind === 'nb_sug_act') {
    const actionId = parts[2];
    const memberRoles =
      interaction.member && 'roles' in interaction.member && !Array.isArray(interaction.member.roles)
        ? [...interaction.member.roles.cache.keys()]
        : [];
    const isManager =
      interaction.user.id === interaction.guild.ownerId ||
      cfg.suggestions.managerRoles.some((r) => memberRoles.includes(r));

    const actCfg = cfg.suggestions.actions.find((a) => a.id === actionId);
    const btnCfg = cfg.suggestions.reviewButtons.find((b) => b.actionId === actionId || b.id === actionId);
    const allowedByBtn = btnCfg?.allowedRoles?.some((r) => memberRoles.includes(r));

    if (!isManager && !allowedByBtn) {
      await interaction
        .reply({ content: 'You do not have permission to review suggestions.', flags: MessageFlags.Ephemeral })
        .catch(() => null);
      return;
    }

    if (actCfg?.newStatus) doc.status = actCfg.newStatus;
    doc.lastActionName = actCfg?.name ?? actionId;
    doc.reviewedBy = interaction.user.id;

    // Auto-move Kanban column matching action
    const matchingCol = await SuggestionColumnModel.findOne({
      guildId: interaction.guild.id,
      autoMoveActionId: actionId,
    }).lean<{ _id: unknown } | null>();
    if (matchingCol) {
      doc.columnId = String(matchingCol._id);
    }
    await doc.save();

    await interaction
      .update({
        components: actCfg?.removeButtonsAfter ? [] : undefined,
        content: `Suggestion **#${doc.suggestionNumber}** status: **${doc.status}** (updated by <@${interaction.user.id}>)`,
      })
      .catch(() => null);
  }
}
