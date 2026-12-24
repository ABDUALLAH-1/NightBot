import type { ModerationConfig } from '@nightbot/shared';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, type ButtonInteraction } from 'discord.js';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { MemberNoteModel } from '../../db/models/Moderation.js';
import { getUserCases } from '../../services/caseService.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { buildNightEmbed, isMemberMod, toReplyBody, type CommandReplyPayload } from '../commands/helpers.js';
import { tr, trAction, type BotText } from '../../i18n/index.js';

export type ModlogsPage = ModerationConfig['defaultModlogsPage'];

const PAGES: Array<[ModlogsPage, BotText]> = [
  ['overview', 'Overview'],
  ['modlogs', 'Modlogs'],
  ['notes', 'Notes'],
];

export async function buildModlogsPage(
  guildId: string,
  userId: string,
  page: ModlogsPage,
  cfg: Pick<GuildConfigDoc, 'core' | 'moderation' | 'autoPunish'>
): Promise<CommandReplyPayload> {
  const cases = await getUserCases(guildId, userId, cfg.moderation.showVoidedCases);
  const notes = await MemberNoteModel.find({ guildId, targetId: userId }).sort({ createdAt: -1 }).lean();

  let title: string;
  let body: string;
  if (page === 'notes') {
    title = tr(cfg, 'Notes for {userId} ({count})', { userId, count: notes.length });
    body =
      notes
        .map((n) =>
          tr(cfg, '`{noteId}` by <@{author}>: {content}', { noteId: n.noteId, author: n.authorId, content: n.content })
        )
        .join('\n') || tr(cfg, 'No notes.');
  } else if (page === 'overview') {
    const active = cases.filter((c) => !c.voided);
    const counts = new Map<string, number>();
    for (const c of active) counts.set(c.action, (counts.get(c.action) ?? 0) + 1);
    const values = cfg.autoPunish.pointValues as Record<string, number>;
    const points = active.reduce((sum, c) => sum + (values[c.action] ?? 0), 0);
    title = tr(cfg, 'Overview for {userId}', { userId });
    const latest = active[0];
    body = [
      tr(cfg, '**Member:** <@{user}>', { user: userId }),
      tr(cfg, '**Cases:** {count}', { count: active.length }),
      [...counts].map(([action, n]) => `${trAction(cfg, action)}: ${n}`).join(' • '),
      tr(cfg, '**Points:** {points}', { points }),
      tr(cfg, '**Notes:** {count}', { count: notes.length }),
      latest &&
        tr(cfg, '**Latest case:** #{number} {action} ({reason})', {
          number: latest.caseNumber,
          action: trAction(cfg, latest.action),
          reason: latest.reason,
        }),
    ]
      .filter(Boolean)
      .join('\n');
  } else {
    if (cfg.moderation.modlogsSortOrder === 'oldest') cases.reverse();
    title = tr(cfg, 'Modlogs for {userId} ({count})', { userId, count: cases.length });
    body =
      cases
        .slice(0, 10)
        .map(
          (c) =>
            `**#${c.caseNumber}** [${trAction(cfg, c.action)}]${c.voided ? ` ~~${tr(cfg, 'VOIDED')}~~` : ''} — ${c.reason}`
        )
        .join('\n') || tr(cfg, 'No moderation cases found for <@{userId}>.', { userId });
  }

  const buttons = PAGES.map(([id, label]) =>
    new ButtonBuilder()
      .setCustomId(`nb_ml:${id}:${userId}`)
      .setLabel(tr(cfg, label))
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
    await interaction.reply({
      content: tr(cfg, 'Only moderators can look at modlogs.'),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  const next = PAGES.find(([id]) => id === page)?.[0] ?? 'modlogs';
  await interaction.update(toReplyBody(await buildModlogsPage(interaction.guild.id, userId, next, cfg), cfg));
}
