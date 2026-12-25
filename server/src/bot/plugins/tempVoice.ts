import {
  ActionRowBuilder,
  MessageFlags,
  UserSelectMenuBuilder,
  type ButtonInteraction,
  type GuildMember,
  type ModalSubmitInteraction,
  type UserSelectMenuInteraction,
  type VoiceChannel,
} from 'discord.js';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import type { TempVoiceDoc } from '../../db/models/Voice.js';
import { tr } from '../../i18n/index.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import {
  canControl,
  claim,
  findTempVoice,
  handOver,
  kick,
  letIn,
  rename,
  setLimit,
  toggle,
  VOICE_BUTTON,
  type VoiceAction,
} from '../../services/tempVoice.js';
import { buildModal, readModal, type ModalField } from '../modalForm.js';

const PICK = 'nb_vc_pick:';
const FORM = 'nb_vc_form:';

/** Everything on buttons, lists and forms of Temporary Channels starts like this. */
export const isVoiceId = (customId: string) => customId.startsWith('nb_vc');

type VoiceInteraction = ButtonInteraction | ModalSubmitInteraction | UserSelectMenuInteraction;

const question = (action: string, cfg: GuildConfigDoc): ModalField =>
  action === 'rename'
    ? { id: 'value', type: 'short', label: tr(cfg, 'New name'), required: true }
    : { id: 'value', type: 'short', label: tr(cfg, 'How many people? (0 = no limit)'), required: true };

const PEOPLE_ACTIONS = { letin: letIn, kick, handover: handOver } as const;
const isPeopleAction = (action: string): action is keyof typeof PEOPLE_ACTIONS => Object.hasOwn(PEOPLE_ACTIONS, action);

async function pressButton(
  interaction: ButtonInteraction,
  action: VoiceAction,
  channel: VoiceChannel,
  cfg: GuildConfigDoc,
  doc: TempVoiceDoc,
  member: GuildMember
): Promise<void> {
  if (action === 'rename' || action === 'limit') {
    const title = action === 'rename' ? tr(cfg, 'Rename') : tr(cfg, 'Limit');
    await interaction.showModal(buildModal(`${FORM}${action}`, title, [question(action, cfg)]));
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (isPeopleAction(action)) {
    const list = new UserSelectMenuBuilder().setCustomId(`${PICK}${action}`).setPlaceholder(tr(cfg, 'Pick a member'));
    await interaction.editReply({
      components: [new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(list)],
    });
    return;
  }
  const text =
    action === 'claim'
      ? await claim(channel, cfg, doc, member)
      : await toggle(channel, cfg, doc, action === 'lock' ? 'locked' : 'hidden');
  await interaction.editReply({ content: text, allowedMentions: { parse: [] } });
}

/** The channel says which Temporary Channel is meant, so ids cannot be made up. */
export async function handleVoiceInteraction(interaction: VoiceInteraction): Promise<void> {
  const { guild, customId, channelId } = interaction;
  if (!guild || !channelId) return;
  const cfg = await getGuildConfig(guild.id);
  const refuse = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => null);

  const doc = await findTempVoice(guild.id, channelId);
  const channel = guild.channels.cache.get(channelId) as VoiceChannel | undefined;
  if (!doc || !channel) return void (await refuse(tr(cfg, 'This is not a temporary channel any more.')));
  const member = await guild.members.fetch(interaction.user.id);
  const action = customId.slice(customId.indexOf(':') + 1);
  if (action !== 'claim' && !canControl(member, doc, cfg)) {
    return void (await refuse(tr(cfg, 'Only the owner of this channel can do that.')));
  }

  if (interaction.isButton() && customId.startsWith(VOICE_BUTTON)) {
    return pressButton(interaction, action as VoiceAction, channel, cfg, doc, member);
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  let text = tr(cfg, 'Only the owner of this channel can do that.');
  if (interaction.isModalSubmit()) {
    const value = readModal([question(action, cfg)], interaction.fields).answers[0]?.answer ?? '';
    text = action === 'rename' ? await rename(channel, cfg, value) : await setLimit(channel, cfg, value);
  } else if (interaction.isUserSelectMenu() && isPeopleAction(action)) {
    const target = await guild.members.fetch(interaction.values[0] ?? '').catch(() => null);
    text = target
      ? await PEOPLE_ACTIONS[action](channel, cfg, doc, target)
      : tr(cfg, 'That member is not in this server.');
  }
  await interaction.editReply({ content: text, allowedMentions: { parse: [] } });
}
