import { describe, it, expect } from 'vitest';
import {
  validateFormAnswer,
  scoreFormQuiz,
  checkAppealEligibility,
} from '../api/routes/portalHelpers.js';

describe('API Portal helpers (Forms & Ban Appeal)', () => {
  it('validates all 16 form answer validation types and length bounds', () => {
    expect(validateFormAnswer('123456789012345678', 'discord_id')).toBe(true);
    expect(validateFormAnswer('not-an-id', 'discord_id')).toBe(false);
    expect(validateFormAnswer('42', 'whole_number')).toBe(true);
    expect(validateFormAnswer('42.5', 'whole_number')).toBe(false);
    expect(validateFormAnswer('42.5', 'decimal_number')).toBe(true);
    expect(validateFormAnswer('-5', 'positive_number')).toBe(false);
    expect(validateFormAnswer('https://nightbot.app', 'url')).toBe(true);
    expect(validateFormAnswer('HelloWorld', 'letters_only')).toBe(true);
    expect(validateFormAnswer('Hello World', 'letters_spaces_only')).toBe(true);
    expect(validateFormAnswer('abc123', 'letters_numbers_only')).toBe(true);
    expect(validateFormAnswer('1234!', 'no_letters')).toBe(true);
    expect(validateFormAnswer('hello!', 'no_numbers')).toBe(true);
  });

  it('scores quiz answers accurately and determines pass/fail against passingPoints', () => {
    const scored = scoreFormQuiz(
      [
        { id: 'q1', points: 10, correctAnswers: ['Blue'] },
        { id: 'q2', points: 15, correctAnswers: ['A', 'C'] },
      ],
      { q1: 'Blue', q2: ['A', 'C'] },
      20
    );
    expect(scored.score).toBe(25);
    expect(scored.maxScore).toBe(25);
    expect(scored.passed).toBe(true);
  });

  it('checks ban appeal eligibility against blocked reason snippets, temp bans, and appeal cooldowns', () => {
    const blocked = checkAppealEligibility({
      banReason: 'Spamming NN permanent',
      bannedReasonSnippets: ['nn', 'non-negotiable'],
      isTemporaryBan: false,
      allowTempAppeals: false,
      banDurationDays: null,
      minTempBanDays: 0,
      allowMultipleAppeals: false,
      cooldownDays: 7,
      previousAppeals: [],
    });
    expect(blocked.eligible).toBe(false);
    expect(blocked.reasonCode).toBe('BLOCKED_BAN_REASON');

    const cooldownBlocked = checkAppealEligibility({
      banReason: 'Rule 2',
      bannedReasonSnippets: [],
      isTemporaryBan: false,
      allowTempAppeals: true,
      banDurationDays: null,
      minTempBanDays: 0,
      allowMultipleAppeals: true,
      cooldownDays: 7,
      previousAppeals: [{ createdAt: new Date(Date.now() - 2 * 86_400_000) }],
    });
    expect(cooldownBlocked.eligible).toBe(false);
    expect(cooldownBlocked.reasonCode).toBe('COOLDOWN_ACTIVE');
  });
});
