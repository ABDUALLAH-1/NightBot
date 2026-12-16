import type { FormValidationRule } from '@nightbot/shared';

export function validateFormAnswer(
  answer: string,
  rule: FormValidationRule,
  param?: string
): boolean {
  const val = String(answer ?? '').trim();
  switch (rule) {
    case 'none':
      return true;
    case 'discord_id':
      return /^\d{17,21}$/.test(val);
    case 'whole_number':
      return /^-?\d+$/.test(val);
    case 'decimal_number':
      return /^-?\d+(?:\.\d+)?$/.test(val);
    case 'positive_number':
      return /^\d+(?:\.\d+)?$/.test(val) && Number(val) > 0;
    case 'numbers_only':
      return /^\d+$/.test(val);
    case 'letters_only':
      return /^[\p{L}]+$/u.test(val);
    case 'letters_spaces_only':
      return /^[\p{L}\s]+$/u.test(val);
    case 'letters_numbers_only':
      return /^[\p{L}0-9]+$/u.test(val);
    case 'no_letters':
      return !/[\p{L}]/u.test(val);
    case 'no_numbers':
      return !/\d/.test(val);
    case 'url':
      try {
        const u = new URL(val);
        return u.protocol === 'http:' || u.protocol === 'https:';
      } catch {
        return false;
      }
    case 'contains_text':
      return param ? val.toLowerCase().includes(param.toLowerCase()) : true;
    case 'not_contains_text':
      return param ? !val.toLowerCase().includes(param.toLowerCase()) : true;
    case 'starts_with':
      return param ? val.toLowerCase().startsWith(param.toLowerCase()) : true;
    case 'ends_with':
      return param ? val.toLowerCase().endsWith(param.toLowerCase()) : true;
    case 'exact_text':
      return param !== undefined ? val.toLowerCase() === param.toLowerCase() : true;
    default:
      return true;
  }
}

export function scoreFormQuiz(
  questions: Array<{ id: string; points?: number; correctAnswers?: string[] }>,
  answers: Record<string, string | string[]>,
  passingPoints: number
): { score: number; maxScore: number; passed: boolean } {
  let score = 0;
  let maxScore = 0;

  for (const q of questions) {
    const pts = q.points ?? 0;
    const expected = (q.correctAnswers ?? []).map((s) => s.trim().toLowerCase()).sort();
    if (pts <= 0 || expected.length === 0) continue;

    maxScore += pts;
    const rawAns = answers[q.id];
    const given = Array.isArray(rawAns)
      ? rawAns.map((s) => String(s).trim().toLowerCase()).sort()
      : [String(rawAns ?? '').trim().toLowerCase()];

    if (
      given.length === expected.length &&
      expected.every((val, idx) => val === given[idx])
    ) {
      score += pts;
    }
  }

  return {
    score,
    maxScore,
    passed: score >= passingPoints,
  };
}

export function checkAppealEligibility(params: {
  banReason: string;
  bannedReasonSnippets: string[];
  isTemporaryBan: boolean;
  allowTempAppeals: boolean;
  banDurationDays: number | null;
  minTempBanDays: number;
  allowMultipleAppeals: boolean;
  cooldownDays: number;
  previousAppeals: Array<{ createdAt: Date; status?: string }>;
}): {
  eligible: boolean;
  reasonCode?:
    | 'BLOCKED_BAN_REASON'
    | 'TEMP_BAN_NOT_ALLOWED'
    | 'TEMP_BAN_TOO_SHORT'
    | 'ALREADY_APPEALED'
    | 'COOLDOWN_ACTIVE';
  message?: string;
} {
  const lowerReason = (params.banReason || '').toLowerCase();
  const matchedSnippet = params.bannedReasonSnippets.find(
    (s) => s.trim() && lowerReason.includes(s.trim().toLowerCase())
  );
  if (matchedSnippet) {
    return {
      eligible: false,
      reasonCode: 'BLOCKED_BAN_REASON',
      message: 'This ban is marked non-appealable based on your ban reason.',
    };
  }

  if (params.isTemporaryBan) {
    if (!params.allowTempAppeals) {
      return {
        eligible: false,
        reasonCode: 'TEMP_BAN_NOT_ALLOWED',
        message: 'Temporary bans cannot be appealed on this server.',
      };
    }
    if (
      params.banDurationDays !== null &&
      params.banDurationDays < params.minTempBanDays
    ) {
      return {
        eligible: false,
        reasonCode: 'TEMP_BAN_TOO_SHORT',
        message: `Only temporary bans of at least ${params.minTempBanDays} days can be appealed.`,
      };
    }
  }

  if (!params.allowMultipleAppeals && params.previousAppeals.length > 0) {
    return {
      eligible: false,
      reasonCode: 'ALREADY_APPEALED',
      message: 'You have already submitted an appeal for this server.',
    };
  }

  if (params.cooldownDays > 0 && params.previousAppeals.length > 0) {
    const latestMs = Math.max(
      ...params.previousAppeals.map((a) => new Date(a.createdAt).getTime())
    );
    const waitMs = params.cooldownDays * 86_400_000;
    if (Date.now() - latestMs < waitMs) {
      return {
        eligible: false,
        reasonCode: 'COOLDOWN_ACTIVE',
        message: `Please wait ${params.cooldownDays} days between ban appeals.`,
      };
    }
  }

  return { eligible: true };
}
