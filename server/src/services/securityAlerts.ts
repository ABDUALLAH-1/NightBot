import type { Guild, Message } from 'discord.js';
import type { GuildConfigDoc } from '../db/models/GuildConfig.js';
import { buildNightEmbed } from '../bot/commands/helpers.js';

export const ALERT_COLORS = { danger: '#f31260', warning: '#f5a524', ok: '#17c964' } as const;

export interface SecurityAlert {
  title: string;
  description: string;
  color?: string;
  /** Pings the alert roles. */
  urgent?: boolean;
}

export const alertEmbed = ({ title, description, color }: SecurityAlert) =>
  buildNightEmbed(title, description.slice(0, 4000), color ?? ALERT_COLORS.danger);

/** Posts an alert in a log channel. Returns the message, so it can be updated when more is known. */
export async function postAlert(
  guild: Guild,
  channelId: string | undefined,
  alert: SecurityAlert,
  roles: string[] = []
): Promise<Message | null> {
  const channel = channelId ? await guild.channels.fetch(channelId).catch(() => null) : null;
  if (!channel?.isTextBased() || channel.isDMBased()) return null;
  return channel
    .send({
      content: roles.map((id) => `<@&${id}>`).join(' ') || undefined,
      embeds: [alertEmbed(alert)],
      allowedMentions: { roles },
    })
    .catch(() => null);
}

export const postSecurityAlert = (guild: Guild, cfg: Pick<GuildConfigDoc, 'security'>, alert: SecurityAlert) =>
  postAlert(guild, cfg.security.logChannelId, alert, alert.urgent ? cfg.security.alertRoles : []);

/** Tells the server owner directly: a nuke may have deleted the log channel. */
export async function alertOwner(guild: Guild, alert: SecurityAlert): Promise<boolean> {
  const owner = await guild.client.users.fetch(guild.ownerId).catch(() => null);
  const sent = await owner?.send({ embeds: [alertEmbed(alert)] }).catch(() => null);
  return Boolean(sent);
}
