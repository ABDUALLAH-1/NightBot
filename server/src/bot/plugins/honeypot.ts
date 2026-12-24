import type { GuildTextBasedChannel, Message } from 'discord.js';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { tr } from '../../i18n/index.js';
import { applyAutomaticPunishment } from '../../services/punishmentService.js';
import { ALERT_COLORS, alertEmbed, postSecurityAlert } from '../../services/securityAlerts.js';
import { isMemberMod } from '../commands/helpers.js';

/** Hacked accounts write in many channels at once; one removal is enough. */
const removing = new Set<string>();

/** Returns true when the message was caught in the Honeypot Channel. */
export async function handleHoneypotMessage(message: Message, cfg: GuildConfigDoc): Promise<boolean> {
  const { honeypot } = cfg.security;
  if (!cfg.enabledPlugins?.security || !honeypot.enabled || message.channel.id !== honeypot.channelId) return false;
  const { guild, member, author } = message;
  if (!guild || !member || author.bot || isMemberMod(member, cfg)) return false;

  const key = `${guild.id}:${author.id}`;
  if (removing.has(key)) return true;
  removing.add(key);
  try {
    // Must go first: NightBot cannot write to someone it shares no server with.
    await author
      .send(
        tr(
          cfg,
          'You were removed from **{server}** because your account wrote in a trap channel that real members never use.\n\nYour account may be hacked. Change your password, and remove apps you do not know in your Discord settings. After that you can join the server again.',
          { server: guild.name }
        )
      )
      .catch(() => null);
    const removed = await applyAutomaticPunishment({
      guild,
      targetId: author.id,
      action: 'softban',
      reason: tr(cfg, 'Wrote in the Honeypot Channel'),
    });
    if (!removed) await message.delete().catch(() => null);

    await postSecurityAlert(guild, cfg, {
      title: tr(cfg, 'Honeypot Channel caught an account'),
      description: [
        tr(cfg, '**User:** <@{user}> ({username})', { user: author.id, username: author.username }),
        message.content && tr(cfg, '**Content:** {excerpt}', { excerpt: message.content.slice(0, 500) }),
        removed
          ? tr(cfg, 'NightBot deleted their messages from the last day and removed them. They can join again.')
          : tr(
              cfg,
              '**NightBot could not remove them.** Check that its role is above theirs and that it may ban members.'
            ),
      ]
        .filter(Boolean)
        .join('\n'),
      color: ALERT_COLORS.warning,
      urgent: !removed,
    });
  } finally {
    removing.delete(key);
  }
  return true;
}

/** Real members need to know, otherwise a curious one removes themselves. */
export async function postHoneypotNotice(
  channel: GuildTextBasedChannel,
  cfg: Pick<GuildConfigDoc, 'core'>
): Promise<void> {
  await channel.send({
    embeds: [
      alertEmbed({
        title: tr(cfg, '⚠️ Do not write here'),
        description: tr(
          cfg,
          'This channel catches hacked accounts. Anyone who writes here is removed from the server automatically.'
        ),
        color: ALERT_COLORS.warning,
      }),
    ],
  });
}
