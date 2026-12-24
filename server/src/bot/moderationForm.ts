import type { ModalBuilder, ModalSubmitInteraction } from 'discord.js';
import type { GuildConfigDoc } from '../db/models/GuildConfig.js';
import { tr } from '../i18n/index.js';
import { buildModal, readModal, type ModalField } from './modalForm.js';

type FormCommand = 'ban' | 'mute';
type Settings = Pick<GuildConfigDoc, 'core' | 'moderation'>;

const FORM_ID = /^nb_mod:(ban|mute):(\d+)$/;

export function moderationFormFields(command: FormCommand, config: Settings): ModalField[] {
  const { requireReasons, requireMuteDuration } = config.moderation;
  return [
    {
      id: 'duration',
      type: 'short',
      label: tr(config, 'Duration (e.g. 1h or 7d)'),
      required: command === 'mute' && requireMuteDuration,
    },
    { id: 'reason', type: 'short', label: tr(config, 'Reason'), required: requireReasons },
  ];
}

/** Right-clicking a member gives no reason or length, so a form asks when the server requires one. */
export function buildModerationForm(command: string, targetId: string, config: Settings): ModalBuilder | null {
  if (command !== 'ban' && command !== 'mute') return null;
  const fields = moderationFormFields(command, config);
  if (!fields.some((field) => field.required)) return null;
  return buildModal(`nb_mod:${command}:${targetId}`, tr(config, command === 'ban' ? 'Ban User' : 'Mute User'), fields);
}

/** The submitted form as the command it stands for, or null when it is another form. */
export function readModerationForm(interaction: Pick<ModalSubmitInteraction, 'customId' | 'fields'>, config: Settings) {
  const match = FORM_ID.exec(interaction.customId);
  if (!match) return null;
  const command = match[1] as FormCommand;
  const { answers } = readModal(moderationFormFields(command, config), interaction.fields);
  const answer = (index: number) => answers[index]?.answer.trim() ?? '';
  return {
    command,
    args: [match[2]!, ...answer(1).split(/\s+/).filter(Boolean)],
    explicitDuration: answer(0) || null,
  };
}
