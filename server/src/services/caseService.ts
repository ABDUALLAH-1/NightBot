import type { ModerationPresetReason } from '@nightbot/shared';
import { allocateCaseNumber } from '../db/models/GuildConfig.js';
import { ModCaseModel, type ModActionType, type ModCaseDoc } from '../db/models/Moderation.js';

export function resolvePresetReason(
  rawReason: string,
  presets: ModerationPresetReason[],
  fallback = 'No reason provided'
): string {
  const trimmed = rawReason.trim();
  if (!trimmed) return fallback;
  const match = presets.find((p) => p.shortcut.toLowerCase() === trimmed.toLowerCase());
  return match ? match.reason : trimmed;
}

export interface ModStatsCaseInput {
  caseNumber: number;
  action: ModActionType;
  moderatorId: string;
  automatic: boolean;
  voided: boolean;
  createdAt: Date;
}

export interface ModStatsSummary {
  totalActiveCases: number;
  firstCaseNumber: number | null;
  latestCaseNumber: number | null;
  byAction: Record<ModActionType, number>;
  byModerator: Record<string, { total: number; automatic: number; manual: number }>;
}

export function computeModStatsSummary(cases: ModStatsCaseInput[]): ModStatsSummary {
  const byAction: Record<ModActionType, number> = {
    warn: 0,
    mute: 0,
    unmute: 0,
    kick: 0,
    softban: 0,
    ban: 0,
    unban: 0,
    lock: 0,
    unlock: 0,
    quarantine: 0,
    unquarantine: 0,
  };
  const byModerator: Record<string, { total: number; automatic: number; manual: number }> = {};

  let totalActiveCases = 0;
  let firstCaseNumber: number | null = null;
  let latestCaseNumber: number | null = null;

  for (const c of cases) {
    if (c.voided) continue;
    totalActiveCases++;
    if (firstCaseNumber === null || c.caseNumber < firstCaseNumber) {
      firstCaseNumber = c.caseNumber;
    }
    if (latestCaseNumber === null || c.caseNumber > latestCaseNumber) {
      latestCaseNumber = c.caseNumber;
    }
    byAction[c.action] = (byAction[c.action] ?? 0) + 1;

    const modEntry = byModerator[c.moderatorId] ?? { total: 0, automatic: 0, manual: 0 };
    modEntry.total++;
    if (c.automatic) modEntry.automatic++;
    else modEntry.manual++;
    byModerator[c.moderatorId] = modEntry;
  }

  return {
    totalActiveCases,
    firstCaseNumber,
    latestCaseNumber,
    byAction,
    byModerator,
  };
}

export async function createModCase(input: {
  guildId: string;
  action: ModActionType;
  targetId: string;
  moderatorId: string;
  reason: string;
  durationMs?: number | null;
  automatic?: boolean;
  points?: number;
  savedRoles?: string[];
}): Promise<ModCaseDoc> {
  const caseNumber = await allocateCaseNumber(input.guildId);
  const durationMs = input.durationMs ?? null;
  const expiresAt = durationMs ? new Date(Date.now() + durationMs) : null;

  const created = await ModCaseModel.create({
    guildId: input.guildId,
    caseNumber,
    action: input.action,
    targetId: input.targetId,
    moderatorId: input.moderatorId,
    reason: input.reason || 'No reason provided',
    durationMs,
    expiresAt,
    active: true,
    voided: false,
    automatic: Boolean(input.automatic),
    points: input.points ?? 0,
    savedRoles: input.savedRoles ?? [],
  });
  return created.toObject();
}

export async function editModCaseReason(
  guildId: string,
  caseNumber: number,
  reason: string
): Promise<ModCaseDoc | null> {
  return ModCaseModel.findOneAndUpdate(
    { guildId, caseNumber },
    { $set: { reason } },
    { returnDocument: 'after' }
  ).lean<ModCaseDoc | null>();
}

export async function voidModCase(
  guildId: string,
  caseNumber: number,
  moderatorId: string
): Promise<ModCaseDoc | null> {
  return ModCaseModel.findOneAndUpdate(
    { guildId, caseNumber, voided: false },
    { $set: { voided: true, active: false, voidedBy: moderatorId, voidedAt: new Date() } },
    { returnDocument: 'after' }
  ).lean<ModCaseDoc | null>();
}

export async function voidAllUserCases(
  guildId: string,
  targetId: string,
  moderatorId: string,
  actionFilter?: ModActionType
): Promise<number> {
  const filter: Record<string, unknown> = { guildId, targetId, voided: false };
  if (actionFilter) filter.action = actionFilter;
  const res = await ModCaseModel.updateMany(filter, {
    $set: { voided: true, active: false, voidedBy: moderatorId, voidedAt: new Date() },
  });
  return res.modifiedCount;
}

export async function transferModCases(guildId: string, fromUserId: string, toUserId: string): Promise<number> {
  const res = await ModCaseModel.updateMany({ guildId, targetId: fromUserId }, { $set: { targetId: toUserId } });
  return res.modifiedCount;
}

export async function getUserCases(guildId: string, targetId: string, includeVoided = false): Promise<ModCaseDoc[]> {
  const filter: Record<string, unknown> = { guildId, targetId };
  if (!includeVoided) filter.voided = false;
  return ModCaseModel.find(filter).sort({ caseNumber: -1 }).lean<ModCaseDoc[]>();
}

export async function getGuildModStats(guildId: string, targetId?: string): Promise<ModStatsSummary> {
  const filter: Record<string, unknown> = { guildId };
  if (targetId) filter.targetId = targetId;
  const docs = await ModCaseModel.find(filter)
    .select('caseNumber action moderatorId automatic voided createdAt')
    .lean<ModStatsCaseInput[]>();
  return computeModStatsSummary(docs);
}
