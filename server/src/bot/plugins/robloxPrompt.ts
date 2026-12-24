import type { MessagePayload } from '@nightbot/shared';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  type ButtonInteraction,
  type Guild,
  type GuildTextBasedChannel,
  type MessageCreateOptions,
  type ModalSubmitInteraction,
} from 'discord.js';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { renderMessagePayload } from '../../services/messageRenderer.js';
import { applyRobloxLink, robloxResultText } from '../../services/robloxSync.js';
import { confirmVerification, startVerification } from '../../services/robloxVerification.js';
import { buildModal, readModal } from '../modalForm.js';
import { tr, type HasLanguage } from '../../i18n/index.js';

const START_ID = 'nb_rbx_start';
const CHECK_ID = 'nb_rbx_check';
const FORM_ID = 'nb_rbx_form';
const nameField = (cfg: HasLanguage) =>
  ({ id: 'username', type: 'short', label: tr(cfg, 'Your Roblox username'), required: true }) as const;

/** Posts the message members click to link their Roblox account. */
export async function postRobloxPrompt(
  guild: Guild,
  channel: GuildTextBasedChannel,
  config: Pick<GuildConfigDoc, 'core' | 'roblox'>
): Promise<void> {
  const cfg = config.roblox;
  const rendered = await renderMessagePayload(cfg.promptMessage as MessagePayload, {
    scope: 'roblox',
    guild: { id: guild.id, name: guild.name, memberCount: guild.memberCount },
  });
  const button = new ButtonBuilder()
    .setCustomId(START_ID)
    .setLabel((cfg.promptButtonLabel || tr(config, 'Verify with Roblox')).slice(0, 80))
    .setStyle(ButtonStyle.Primary);
  await channel.send({
    ...rendered,
    components: [...(rendered.components ?? []), new ActionRowBuilder<ButtonBuilder>().addComponents(button)],
  } as MessageCreateOptions);
}

export const isRobloxPrompt = (customId: string) => customId.startsWith('nb_rbx_');

export async function handleRobloxButton(interaction: ButtonInteraction): Promise<void> {
  if (!interaction.guild) return;
  const cfg = await getGuildConfig(interaction.guild.id);
  if (!cfg.enabledPlugins?.roblox) {
    await interaction.reply({
      content: tr(cfg, 'The Roblox plugin is off in this server.'),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (interaction.customId === START_ID) {
    await interaction.showModal(buildModal(FORM_ID, tr(cfg, 'Link Your Roblox Account'), [nameField(cfg)]));
    return;
  }
  if (interaction.customId !== CHECK_ID) return;

  await interaction.deferUpdate();
  const result = await confirmVerification(interaction.user.id);
  if (!result.ok) {
    await interaction.editReply(
      result.error === 'CODE_NOT_FOUND'
        ? {
            content: tr(
              cfg,
              "I can't see `{code}` in your Roblox **About** text yet. Save your profile, wait a few seconds and try again.",
              { code: result.code }
            ),
            embeds: [],
          }
        : { content: tr(cfg, 'That code has expired. Press the verify button again to get a new one.'), components: [] }
    );
    return;
  }
  const member = await interaction.guild.members.fetch(interaction.user.id);
  const synced = await applyRobloxLink(interaction.guild, member, cfg.roblox);
  await interaction.editReply({ content: robloxResultText(synced, cfg), components: [] });
}

export async function handleRobloxForm(interaction: ModalSubmitInteraction): Promise<void> {
  if (!interaction.guild) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const cfg = await getGuildConfig(interaction.guild.id);
  const username = readModal([nameField(cfg)], interaction.fields).answers[0]!.answer;
  const started = await startVerification(interaction.user.id, username);
  if (!started.ok) {
    await interaction.editReply(
      started.error === 'NOT_FOUND'
        ? tr(cfg, "I couldn't find a Roblox account named **{username}**.", { username })
        : tr(cfg, 'Too many people are verifying right now. Please try again in a few minutes.')
    );
    return;
  }
  const check = new ButtonBuilder()
    .setCustomId(CHECK_ID)
    .setLabel(tr(cfg, 'I added the code'))
    .setStyle(ButtonStyle.Success);
  await interaction.editReply({
    content: tr(
      cfg,
      'Put this code anywhere in the **About** text of **{name}** on Roblox, then press the button. It works for 15 minutes.\n```\n{code}\n```',
      { name: started.profile.name, code: started.code }
    ),
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(check)],
  });
}
