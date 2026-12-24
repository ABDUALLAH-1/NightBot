import { PermissionFlagsBits, type AuditLogEvent, type Guild, type GuildAuditLogsEntry } from 'discord.js';

const RECENT_MS = 15_000;
/** Discord writes the audit log a moment after the change itself. */
const AUDIT_DELAY_MS = 1_200;

/** The newest matching audit log entry from the last few seconds, or null (also without permission to look). */
export async function findRecentAuditEntry(
  guild: Guild,
  actions: AuditLogEvent[],
  matches: (entry: GuildAuditLogsEntry) => boolean,
  recentMs = RECENT_MS
): Promise<GuildAuditLogsEntry | null> {
  if (!guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog)) return null;
  await new Promise((resolve) => setTimeout(resolve, AUDIT_DELAY_MS));
  const logs = await guild.fetchAuditLogs({ limit: 10 }).catch(() => null);
  return (
    logs?.entries.find((e) => actions.includes(e.action) && Date.now() - e.createdTimestamp < recentMs && matches(e)) ??
    null
  );
}
