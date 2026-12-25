import {
  MessageFlags,
  type ButtonInteraction,
  type Interaction,
  type MessageContextMenuCommandInteraction,
  type ModalSubmitInteraction,
  type UserContextMenuCommandInteraction,
} from 'discord.js';
import { getGuildConfig } from '../services/guildConfigCache.js';
import { executeBuiltInCommand, handleChatInputCommand, handleSlashAutocomplete } from './commands/dispatcher.js';
import { toReplyBody, type UnifiedCommandContext } from './commands/helpers.js';
import { buildModerationForm, readModerationForm } from './moderationForm.js';
import { handleGiveawayButton, isGiveawayButton } from './plugins/giveaways.js';
import { handleJoinCheckButton, JOIN_CHECK_ID } from './plugins/joinVerification.js';
import { handleLeaderboardButton, isLeaderboardButton } from './plugins/levels.js';
import { handleModlogsButton } from './plugins/modlogPages.js';
import { handleNightNewsButton, handleNightNewsMenu, isNightNewsButton, isNightNewsMenu } from './plugins/nightNews.js';
import { handleReactionRoleButton, handleReactionRoleMenu, MENU_ID } from './plugins/reactionRoles.js';
import {
  buildReportForm,
  handleReportInteraction,
  isReportForm,
  needsReportForm,
  readReportForm,
} from './plugins/reports.js';
import { handleRobloxButton, handleRobloxForm, isRobloxPrompt } from './plugins/robloxPrompt.js';
import {
  buildSuggestionForm,
  handleSuggestionInteraction,
  handleSuggestionReason,
  isSuggestionForm,
  isSuggestionReason,
  readSuggestionForm,
  SUGGESTION_OPEN_ID,
} from './plugins/suggestions.js';
import { handleVoiceInteraction, isVoiceId } from './plugins/tempVoice.js';
import { handleTicketInteraction, isTicketId } from './plugins/tickets.js';

const USER_MENU_COMMANDS: Record<string, string> = {
  'Ban User': 'ban',
  'Mute User': 'mute',
  'View Modlogs': 'modlogs',
  'View Points': 'points',
  'Update Roblox': 'update',
};

type PrivateRun = UserContextMenuCommandInteraction | MessageContextMenuCommandInteraction | ModalSubmitInteraction;

/** Runs a built-in command from a menu or form, with the same checks as `/command`. Only the member sees the reply. */
async function runPrivately(
  interaction: PrivateRun,
  commandName: string,
  args: string[],
  extra: Partial<UnifiedCommandContext> = {}
): Promise<void> {
  if (!interaction.guild) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => null);
  const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
  if (!member) return;
  const cfg = await getGuildConfig(interaction.guild.id);
  await executeBuiltInCommand({
    guild: interaction.guild,
    member,
    channelId: interaction.channelId ?? '',
    authorId: interaction.user.id,
    authorTag: interaction.user.username,
    commandName,
    rawArgs: args.join(' '),
    args,
    config: cfg,
    repliedMessageAuthorId: null,
    alwaysRespond: true,
    reply: async (payload) => {
      await interaction.editReply(toReplyBody(payload, cfg)).catch(() => null);
    },
    ...extra,
  });
}

async function routeButton(interaction: ButtonInteraction): Promise<void> {
  const id = interaction.customId;
  if (id.startsWith('nb_rr:')) return handleReactionRoleButton(interaction);
  if (id.startsWith('nb_ml:')) return handleModlogsButton(interaction);
  if (id === SUGGESTION_OPEN_ID && interaction.guild) {
    const cfg = await getGuildConfig(interaction.guild.id);
    await interaction.showModal(buildSuggestionForm(cfg.suggestions));
    return;
  }
  if (id.startsWith('nb_sug_')) return handleSuggestionInteraction(interaction);
  if (id.startsWith('nb_rep_')) return handleReportInteraction(interaction);
  if (isRobloxPrompt(id)) return handleRobloxButton(interaction);
  if (id === JOIN_CHECK_ID) return handleJoinCheckButton(interaction);
  if (isTicketId(id)) return handleTicketInteraction(interaction);
  if (isVoiceId(id)) return handleVoiceInteraction(interaction);
  if (isGiveawayButton(id)) return handleGiveawayButton(interaction);
  if (isLeaderboardButton(id)) return handleLeaderboardButton(interaction);
  if (isNightNewsButton(id)) return handleNightNewsButton(interaction);
}

async function routeForm(interaction: ModalSubmitInteraction): Promise<void> {
  if (!interaction.guild) return;
  if (isSuggestionReason(interaction.customId)) return handleSuggestionReason(interaction);
  if (isRobloxPrompt(interaction.customId)) return handleRobloxForm(interaction);
  if (isTicketId(interaction.customId)) return handleTicketInteraction(interaction);
  if (isVoiceId(interaction.customId)) return handleVoiceInteraction(interaction);
  const cfg = await getGuildConfig(interaction.guild.id);
  const moderation = readModerationForm(interaction, cfg);
  if (moderation) {
    const { command, args, explicitDuration } = moderation;
    return runPrivately(interaction, command, args, { explicitDuration });
  }
  if (isReportForm(interaction.customId)) {
    const { args, ...answers } = readReportForm(interaction, cfg);
    return runPrivately(interaction, 'report', args, answers);
  }
  if (isSuggestionForm(interaction.customId)) {
    return runPrivately(interaction, 'suggest', [], {
      suggestionForm: readSuggestionForm(interaction, cfg.suggestions),
    });
  }
}

async function routeMessageMenu(interaction: MessageContextMenuCommandInteraction): Promise<void> {
  if (!interaction.guild) return;
  const cfg = await getGuildConfig(interaction.guild.id);
  // A form can only be opened as the very first answer, so this is decided before anything else.
  if (cfg.enabledPlugins?.report && needsReportForm(cfg.report)) {
    await interaction.showModal(buildReportForm('message', interaction.targetId, interaction.channelId, cfg));
    return;
  }
  await runPrivately(interaction, 'report', ['message', interaction.targetId]);
}

export async function routeInteraction(interaction: Interaction): Promise<void> {
  if (interaction.isChatInputCommand()) return handleChatInputCommand(interaction);
  if (interaction.isAutocomplete()) return handleSlashAutocomplete(interaction);
  if (interaction.isButton()) return routeButton(interaction);
  if (interaction.isModalSubmit()) return routeForm(interaction);
  if (interaction.isStringSelectMenu() && interaction.customId === MENU_ID) return handleReactionRoleMenu(interaction);
  if (interaction.isStringSelectMenu() && isNightNewsMenu(interaction.customId))
    return handleNightNewsMenu(interaction);
  if (interaction.isUserSelectMenu() && isVoiceId(interaction.customId)) return handleVoiceInteraction(interaction);
  if (interaction.isMessageContextMenuCommand()) return routeMessageMenu(interaction);
  if (interaction.isUserContextMenuCommand()) {
    const command = USER_MENU_COMMANDS[interaction.commandName];
    if (!command || !interaction.guild) return;
    const form = buildModerationForm(command, interaction.targetId, await getGuildConfig(interaction.guild.id));
    if (form) await interaction.showModal(form);
    else await runPrivately(interaction, command, [interaction.targetId]);
  }
}
