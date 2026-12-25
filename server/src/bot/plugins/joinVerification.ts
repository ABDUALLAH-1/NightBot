import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  type ButtonInteraction,
  type Guild,
  type GuildMember,
  type GuildTextBasedChannel,
  type MessageCreateOptions,
  type PartialGuildMember,
  type Role,
} from 'discord.js';
import { loadEnv } from '../../config/env.js';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { ScheduledTaskModel } from '../../db/models/System.js';
import { tr, trText } from '../../i18n/index.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { offerNightNews } from '../../services/nightNewsMessage.js';
import { renderMessagePayload } from '../../services/messageRenderer.js';
import { isQuarantined } from '../../services/quarantineService.js';
import { ALERT_COLORS, postAlert } from '../../services/securityAlerts.js';
import { isTurnstileReady } from '../../services/turnstile.js';
import { createVerificationToken } from '../../services/verificationLink.js';
import { reactionRoleBlockReason } from './reactionRoles.js';
import { admitMember } from '../memberJoin.js';

export const JOIN_CHECK_ID = 'nb_jv_start';
const HOUR_MS = 3_600_000;

const verifiedRole = (guild: Guild, cfg: GuildConfigDoc): Role | null =>
  guild.roles.cache.get(cfg.joinVerification.verifiedRoleId ?? '') ?? null;

/** True while a member still has to prove they are a person. Without a role to give there is nothing to wait for. */
export function needsJoinVerification(member: GuildMember | PartialGuildMember, cfg: GuildConfigDoc): boolean {
  if (!cfg.enabledPlugins?.['join-verification'] || member.user?.bot) return false;
  const role = verifiedRole(member.guild, cfg);
  return Boolean(role && !member.roles.cache.has(role.id));
}

/** Starts the clock for a new member, in servers that remove people who never verify. */
export async function startVerificationClock(member: GuildMember, cfg: GuildConfigDoc): Promise<void> {
  const { kickUnverified, kickAfterHours } = cfg.joinVerification;
  if (!kickUnverified) return;
  await ScheduledTaskModel.create({
    kind: 'verification_kick',
    guildId: member.guild.id,
    targetId: member.id,
    payload: { joinedAt: member.joinedTimestamp },
    executeAt: new Date(Date.now() + kickAfterHours * HOUR_MS),
  });
}

/** Runs when the clock is up. Members who were here before the Plugin was on never have a clock. */
export async function kickIfUnverified(guild: Guild, userId: string, joinedAt: unknown): Promise<void> {
  const cfg = await getGuildConfig(guild.id);
  if (!cfg.joinVerification.kickUnverified) return;
  const member = await guild.members.fetch(userId).catch(() => null);
  // After leaving and coming back they have a new clock.
  if (!member || member.joinedTimestamp !== joinedAt || !needsJoinVerification(member, cfg)) return;
  const kicked = await member
    .kick(tr(cfg, 'Did not pass Join Verification in time'))
    .then(() => true)
    .catch(() => false);
  await postAlert(guild, cfg.joinVerification.logChannelId, {
    title: kicked ? tr(cfg, 'Removed for not verifying') : tr(cfg, 'Could not remove an unverified member'),
    description: tr(cfg, '**User:** <@{user}> ({username})', { user: userId, username: member.user.username }),
    color: ALERT_COLORS.warning,
  });
}

export type VerificationOutcome = 'done' | 'already' | 'off' | 'cannot_give';

const passing = new Set<string>();

/** Gives the role, then everything that waited for it: the welcome message and automatic roles. */
export async function passJoinVerification(member: GuildMember, cfg: GuildConfigDoc): Promise<VerificationOutcome> {
  const { guild } = member;
  const role = verifiedRole(guild, cfg);
  if (!cfg.enabledPlugins?.['join-verification'] || !role) return 'off';
  const key = `${guild.id}:${member.id}`;
  // A double click must not welcome someone twice.
  if (member.roles.cache.has(role.id) || passing.has(key)) return 'already';
  passing.add(key);
  try {
    const log = (title: string, color: string, detail?: string) =>
      postAlert(guild, cfg.joinVerification.logChannelId, {
        title,
        description: [
          tr(cfg, '**User:** <@{user}> ({username})', { user: member.id, username: member.user.username }),
          detail,
        ]
          .filter(Boolean)
          .join('\n'),
        color,
      });

    const blocked = reactionRoleBlockReason(guild, role);
    const given =
      !blocked &&
      !(await isQuarantined(guild.id, member.id)) &&
      (await member.roles
        .add(role.id, tr(cfg, 'Passed Join Verification'))
        .then(() => true)
        .catch(() => false));
    if (!given) {
      await log(
        tr(cfg, 'Could not let a member in'),
        ALERT_COLORS.danger,
        blocked ? trText(cfg, blocked) : tr(cfg, 'Check that NightBot may manage roles.')
      );
      return 'cannot_give';
    }
    await ScheduledTaskModel.updateMany(
      { kind: 'verification_kick', guildId: guild.id, targetId: member.id, status: 'pending' },
      { $set: { status: 'cancelled' } }
    );
    await admitMember(member, cfg);
    await log(tr(cfg, 'Passed Join Verification'), ALERT_COLORS.ok);
    return 'done';
  } finally {
    passing.delete(key);
  }
}

export async function postJoinPrompt(guild: Guild, channel: GuildTextBasedChannel, cfg: GuildConfigDoc): Promise<void> {
  const { promptMessage, promptButtonLabel } = cfg.joinVerification;
  const rendered = await renderMessagePayload(promptMessage, {
    scope: 'welcome',
    guild: { id: guild.id, name: guild.name, memberCount: guild.memberCount },
  });
  const button = new ButtonBuilder()
    .setCustomId(JOIN_CHECK_ID)
    .setLabel((promptButtonLabel || tr(cfg, 'I am a real person')).slice(0, 80))
    .setStyle(ButtonStyle.Success);
  await channel.send({
    ...rendered,
    components: [...(rendered.components ?? []), new ActionRowBuilder<ButtonBuilder>().addComponents(button)],
  } as MessageCreateOptions);
}

export async function handleJoinCheckButton(interaction: ButtonInteraction): Promise<void> {
  if (!interaction.guild) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const { guild } = interaction;
  const cfg = await getGuildConfig(guild.id);
  const member = await guild.members.fetch(interaction.user.id);

  if (cfg.joinVerification.method === 'website' && needsJoinVerification(member, cfg)) {
    if (!isTurnstileReady()) {
      await interaction.editReply(tr(cfg, 'The website check is not set up yet. Please tell the staff.'));
      return;
    }
    const url = `${loadEnv().publicUrl}/verify/${createVerificationToken(guild.id, member.id)}`;
    const link = new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(tr(cfg, 'Open the check'));
    await interaction.editReply({
      content: tr(cfg, 'Finish the check on our website. This link is only for you and works for 15 minutes.'),
      components: [new ActionRowBuilder<ButtonBuilder>().addComponents(link)],
    });
    return;
  }

  const outcome = await passJoinVerification(member, cfg);
  const answers: Record<VerificationOutcome, string> = {
    done: tr(cfg, 'You are in! Welcome to **{server}**.', { server: guild.name }),
    already: tr(cfg, 'You already passed the check.'),
    off: tr(cfg, 'Join Verification is off in this server.'),
    cannot_give: tr(cfg, 'NightBot could not give you the role. Please tell the staff.'),
  };
  const content = answers[outcome];
  const { components } = outcome === 'done' ? offerNightNews({ content }, 'joinVerification', cfg) : {};
  await interaction.editReply(components ? { content, components } : content);
}
