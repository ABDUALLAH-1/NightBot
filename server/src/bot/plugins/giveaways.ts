import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, type ButtonInteraction } from 'discord.js';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { tr } from '../../i18n/index.js';
import {
  enterGiveaway,
  GIVEAWAY_ENTER,
  GIVEAWAY_LEAVE,
  leaveGiveaway,
  type EnterResult,
} from '../../services/giveawayService.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';

export const isGiveawayButton = (customId: string) =>
  customId.startsWith(GIVEAWAY_ENTER) || customId.startsWith(GIVEAWAY_LEAVE);

function describe(cfg: GuildConfigDoc, result: EnterResult): string {
  if (result.ok) {
    return result.chances > 1
      ? tr(cfg, 'You are in, with {count} entries. Good luck!', { count: result.chances })
      : tr(cfg, 'You are in. Good luck!');
  }
  switch (result.error) {
    case 'over':
      return tr(cfg, 'This giveaway is over.');
    case 'already':
      return tr(cfg, 'You already entered. Do you want to leave?');
    case 'requirements':
      return [tr(cfg, 'You cannot enter yet. You need:'), ...result.missing.map((m) => `• ${m}`)].join('\n');
  }
}

export async function handleGiveawayButton(interaction: ButtonInteraction): Promise<void> {
  const { guild, customId } = interaction;
  if (!guild) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const cfg = await getGuildConfig(guild.id);

  if (customId.startsWith(GIVEAWAY_LEAVE)) {
    const left = await leaveGiveaway(guild.id, interaction.user.id, customId.slice(GIVEAWAY_LEAVE.length));
    await interaction.editReply(left ? tr(cfg, 'You left the giveaway.') : tr(cfg, 'You are not in this giveaway.'));
    return;
  }

  const id = customId.slice(GIVEAWAY_ENTER.length);
  const member = await guild.members.fetch(interaction.user.id);
  const result = await enterGiveaway(member, cfg, id);
  const isIn = !result.ok && result.error === 'already';
  const leave = new ButtonBuilder()
    .setCustomId(`${GIVEAWAY_LEAVE}${id}`)
    .setLabel(tr(cfg, 'Leave the giveaway'))
    .setStyle(ButtonStyle.Danger);
  await interaction.editReply({
    content: describe(cfg, result),
    components: isIn ? [new ActionRowBuilder<ButtonBuilder>().addComponents(leave)] : [],
    allowedMentions: { parse: [] },
  });
}
