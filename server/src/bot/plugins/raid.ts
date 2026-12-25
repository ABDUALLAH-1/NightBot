import type { Client, GuildMember, Message } from 'discord.js';
import type { GuildConfigDoc } from '../../db/models/GuildConfig.js';
import { tr } from '../../i18n/index.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { ALERT_COLORS, alertEmbed, postSecurityAlert, type SecurityAlert } from '../../services/securityAlerts.js';
import { RaidGuard, type Raid } from './raidGuard.js';

const guard = new RaidGuard();
const alerts = new WeakMap<Raid, Message>();

/** Accounts removed because of a Raid. It is one event, so they get no goodbye message and no log of their own. */
const removedByRaid = new Map<string, number>();
const REMEMBER_MS = 5 * 60_000;

export function wasRemovedByRaid(guildId: string, userId: string | null | undefined): boolean {
  return Date.now() - (removedByRaid.get(`${guildId}:${userId}`) ?? 0) < REMEMBER_MS;
}

/** Returns true when the member is part of a Raid and is being removed. */
export async function handleRaidJoin(member: GuildMember, cfg: GuildConfigDoc): Promise<boolean> {
  const settings = cfg.security.raid;
  // Someone with permission to add bots added it; that is never a raid account.
  if (!cfg.enabledPlugins?.security || !settings.enabled || member.user.bot) return false;
  const { guild } = member;
  const { remove, started, raid } = guard.join(guild.id, member.id, settings);
  if (!raid) return false;

  const reason = tr(cfg, 'Raid protection');
  const removing = remove.map(async (userId) => {
    const target = userId === member.id ? member : guild.members.cache.get(userId);
    if (!target) return;
    removedByRaid.set(`${guild.id}:${userId}`, Date.now());
    try {
      await target.kick(reason);
      raid.removed++;
    } catch {
      removedByRaid.delete(`${guild.id}:${userId}`);
      raid.failed++;
    }
  });

  if (started) {
    const sent = await postSecurityAlert(guild, cfg, {
      title: tr(cfg, 'Raid detected'),
      description: tr(
        cfg,
        '{count} accounts joined within {seconds} seconds. NightBot removes them and everyone who joins until {minutes} minutes after the last wave. Real people can join again after that.',
        { count: remove.length, seconds: settings.windowSec, minutes: settings.quietMinutes }
      ),
      urgent: true,
    });
    if (sent) alerts.set(raid, sent);
  }
  await Promise.all(removing);
  return true;
}

/** Turns the alert of each Raid that is over into its summary. */
export async function closeFinishedRaids(client: Client, now = Date.now()): Promise<void> {
  for (const [key, at] of removedByRaid) if (now - at > REMEMBER_MS) removedByRaid.delete(key);
  for (const { guildId, raid } of guard.finished(now)) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) continue;
    const cfg = await getGuildConfig(guildId);
    const summary: SecurityAlert = {
      title: tr(cfg, 'Raid over'),
      description: [
        tr(cfg, '**Removed accounts:** {count}', { count: raid.removed }),
        raid.failed > 0 &&
          tr(cfg, '**Could not be removed:** {count}. Check that NightBot may kick members.', { count: raid.failed }),
        tr(cfg, '**Started:** <t:{time}:f>', { time: Math.floor(raid.startedAt / 1000) }),
        tr(cfg, '**Last wave:** <t:{time}:f>', { time: Math.floor(raid.lastWaveAt / 1000) }),
      ]
        .filter(Boolean)
        .join('\n'),
      color: raid.failed > 0 ? ALERT_COLORS.warning : ALERT_COLORS.ok,
    };
    const edited = await alerts
      .get(raid)
      ?.edit({ embeds: [alertEmbed(summary)] })
      .catch(() => null);
    if (!edited) await postSecurityAlert(guild, cfg, summary);
  }
}
