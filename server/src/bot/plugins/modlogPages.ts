import type { ModerationConfig } from '@nightbot/shared';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, type ButtonInteraction } from 'discord.js';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { MemberNoteModel } from '../../db/models/Moderation.js';
import { getUserCases } from '../../services/caseService.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { buildNightEmbed, isMemberMod, toReplyBody, type CommandReplyPayload } from '../commands/helpers.js';

export type ModlogsPage = ModerationConfig['defaultModlogsPage'];

const PAGES: Array<[ModlogsPage, string]> = [
  ['overview', 'Overview'],
  ['modlogs', 'Modlogs'],
  ['notes', 'Notes'],
];

export async function buildModlogsPage(
  guildId: string,
  userId: string,
  page: ModlogsPage,
  cfg: Pick<GuildConfigDoc, 'moderation' | 'autoPunish'>
): Promise<CommandReplyPayload> {
  const cases = await getUserCases(guildId, userId, cfg.moderation.showVoidedCases);
  const notes = await MemberNoteModel.find({ guildId, targetId: userId }).sort({ createdAt: -1 }).lean();

  let title: string;
  let body: string;
  if (page === 'notes') {
    title = `Notes for ${userId} (${notes.length})`;
    body = notes.map((n) => `\`${n.noteId}\` by <@${n.authorId}>: ${n.content}`).join('\n') || 'No notes.';
  } else if (page === 'overview') {
    const active = cases.filter((c) => !c.voided);
    const counts = new Map<string, number>();
    for (const c of active) counts.set(c.action, (counts.get(c.action) ?? 0) + 1);
    const values = cfg.autoPunish.pointValues as Record<string, number>;
    const points = active.reduce((sum, c) => sum + (values[c.action] ?? 0), 0);
    title = `Overview for ${userId}`;
    body = [
      `**Member:** <@${userId}>`,
      `**Cases:** ${active.length}`,
      [...counts].map(([action, n]) => `${action}: ${n}`).join(' • '),
      `**Points:** ${points}`,
      `**Notes:** ${notes.length}`,
      active[0] && `**Latest case:** #${active[0].caseNumber} ${active[0].action.toUpperCase()} (${active[0].reason})`,
    ]
      .filter(Boolean)
      .join('\n');
  } else {
    if (cfg.moderation.modlogsSortOrder === 'oldest') cases.reverse();
    title = `Modlogs for ${userId} (${cases.length})`;
    body =
      cases
        .slice(0, 10)
        .map((c) => `**#${c.caseNumber}** [${c.action.toUpperCase()}]${c.voided ? ' ~~VOIDED~~' : ''} — ${c.reason}`)
        .join('\n') || `No moderation cases found for <@${userId}>.`;
  }

  const buttons = PAGES.map(([id, label]) =>
    new ButtonBuilder()
      .setCustomId(`nb_ml:${id}:${userId}`)
      .setLabel(label)
      .setStyle(id === page ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setDisabled(id === page)
  );
  return {
    embed: buildNightEmbed(title, body),
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(buttons)],
  };
}

export async function handleModlogsButton(interaction: ButtonInteraction): Promise<void> {
  if (!interaction.guild) return;
  const [, page, userId = ''] = interaction.customId.split(':');
  const cfg = await getGuildConfig(interaction.guild.id);
  const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
  if (!member || !isMemberMod(member, cfg)) {
    await interaction.reply({ content: 'Only moderators can look at modlogs.', flags: MessageFlags.Ephemeral });
    return;
  }
  const next = PAGES.find(([id]) => id === page)?.[0] ?? 'modlogs';
  await interaction.update(toReplyBody(await buildModlogsPage(interaction.guild.id, userId, next, cfg), cfg));
}
