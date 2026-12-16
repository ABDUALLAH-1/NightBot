import { DISCORD_LIMITS } from '@nightbot/shared';
import { UsageLogModel } from '../db/models/System.js';

export type UsageLogKind = 'dashboard' | 'command';

export async function recordUsageLog(input: {
  guildId: string;
  kind: UsageLogKind;
  actorId: string;
  actorTag: string;
  summary: string;
  dangerous?: boolean;
}): Promise<void> {
  await UsageLogModel.create({
    guildId: input.guildId,
    kind: input.kind,
    actorId: input.actorId,
    actorTag: input.actorTag,
    summary: input.summary,
    dangerous: Boolean(input.dangerous),
  });
}

export async function getUsageLogs(
  guildId: string,
  kind?: UsageLogKind,
  limit: number = DISCORD_LIMITS.USAGE_LOGS_MAX_DISPLAY
) {
  const filter: Record<string, unknown> = { guildId };
  if (kind) filter.kind = kind;
  return UsageLogModel.find(filter)
    .sort({ createdAt: -1 })
    .limit(Math.min(limit, DISCORD_LIMITS.USAGE_LOGS_MAX_DISPLAY))
    .lean();
}
