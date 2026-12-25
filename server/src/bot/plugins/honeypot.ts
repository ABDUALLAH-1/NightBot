import type { Guild, GuildTextBasedChannel, Message } from 'discord.js';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { tr } from '../../i18n/index.js';
import { applyAutomaticPunishment } from '../../services/punishmentService.js';
import { updateGuildConfig } from '../../services/guildConfigCache.js';
import {
  ALERT_COLORS,
  alertEmbed,
  alertOwner,
  postSecurityAlert,
  type SecurityAlert,
} from '../../services/securityAlerts.js';
import { isMemberMod } from '../commands/helpers.js';
import { ActionLimiter } from './actionLimiter.js';

/** Hacked accounts write in many channels at once; one removal is enough. */
const removing = new Set<string>();

/**
 * A trap that catches many people quickly is probably a normal channel that someone picked by mistake,
 * or on purpose. Then real members are being removed, so it stops and asks the owner to look.
 */
const SAFETY_STOP = { removals: 10, withinMs: 10 * 60_000 };
const removals = new ActionLimiter<'removed'>();

async function stopIfSuspicious(guild: Guild, cfg: GuildConfigDoc): Promise<void> {
  const recent = removals.record(guild.id, 'removed', 1, SAFETY_STOP.withinMs);
  if (recent.length < SAFETY_STOP.removals) return;
  removals.forget(guild.id);
  await updateGuildConfig(guild.id, { $set: { 'security.honeypot.enabled': false } });
  const alert: SecurityAlert = {
    title: tr(cfg, 'The Honeypot Channel in {server} switched itself off', { server: guild.name }),
    description: tr(
      cfg,
      'It removed {count} accounts within {minutes} minutes. Is <#{channel}> really a trap that no real member uses? If it is, turn it on again on the dashboard under Security.',
      {
        count: recent.length,
        minutes: SAFETY_STOP.withinMs / 60_000,
        channel: cfg.security.honeypot.channelId,
      }
    ),
    urgent: true,
  };
  await Promise.all([alertOwner(guild, alert), postSecurityAlert(guild, cfg, alert)]);
}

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
    if (removed) await stopIfSuspicious(guild, cfg);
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
