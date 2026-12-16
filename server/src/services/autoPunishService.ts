import type { AutoPunishConfig, AutoPunishRule } from '@nightbot/shared';

export interface AutoPunishCaseInput {
  action: 'warn' | 'mute' | 'unmute' | 'kick' | 'softban' | 'ban' | 'unban' | 'lock' | 'unlock';
  voided: boolean;
  automatic: boolean;
  createdAt: Date;
}

export interface AutoPunishEvaluation {
  rule: AutoPunishRule;
  currentScore: number;
}

export type AutoPunishConfigWithToggle = AutoPunishConfig & {
  enabled?: boolean;
};

function caseMatchesTimeframe(c: AutoPunishCaseInput, timeframeMs: number | null, nowMs: number): boolean {
  if (c.voided) return false;
  if (timeframeMs === null || timeframeMs <= 0) return true;
  return nowMs - c.createdAt.getTime() <= timeframeMs;
}

export function evaluateAutoPunish(
  config: AutoPunishConfigWithToggle,
  cases: AutoPunishCaseInput[],
  nowMs: number = Date.now()
): AutoPunishEvaluation | null {
  if (config.enabled === false || config.rules.length === 0) return null;

  let bestMatch: AutoPunishEvaluation | null = null;

  for (const rule of config.rules) {
    const activeCases = cases.filter((c) => caseMatchesTimeframe(c, rule.timeframeMs, nowMs));
    let score = 0;

    if (config.mode === 'points') {
      for (const c of activeCases) {
        if (c.action === 'warn') score += config.pointValues.warn;
        else if (c.action === 'mute') score += config.pointValues.mute;
        else if (c.action === 'kick') score += config.pointValues.kick;
        else if (c.action === 'softban') score += config.pointValues.softban;
        else if (c.action === 'ban') score += config.pointValues.ban;
      }
    } else {
      for (const c of activeCases) {
        if (!rule.trackAction || rule.trackAction === 'all' || c.action === rule.trackAction) {
          score++;
        }
      }
    }

    if (score >= rule.threshold) {
      if (!bestMatch || rule.threshold > bestMatch.rule.threshold) {
        bestMatch = { rule, currentScore: score };
      }
    }
  }

  return bestMatch;
}
