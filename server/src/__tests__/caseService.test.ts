import { describe, it, expect } from 'vitest';
import { computeModStatsSummary, resolvePresetReason } from '../services/caseService.js';

describe('CaseService helpers', () => {
  it('resolves shortcut preset reasons case-insensitively and preserves custom text otherwise', () => {
    const presets = [
      { shortcut: 'r1', reason: 'Rule #1 - Be respectful' },
      { shortcut: 'spam', reason: 'Flooding chat channels' },
    ];
    expect(resolvePresetReason('r1', presets)).toBe('Rule #1 - Be respectful');
    expect(resolvePresetReason('R1', presets)).toBe('Rule #1 - Be respectful');
    expect(resolvePresetReason('Custom reason here', presets)).toBe('Custom reason here');
  });

  it('computes moderator leaderboard and per-action counts including automatic flags', () => {
    const stats = computeModStatsSummary([
      {
        caseNumber: 1,
        action: 'warn',
        moderatorId: 'm1',
        automatic: false,
        voided: false,
        createdAt: new Date('2026-01-01'),
      },
      {
        caseNumber: 2,
        action: 'mute',
        moderatorId: 'm1',
        automatic: true,
        voided: false,
        createdAt: new Date('2026-01-02'),
      },
      {
        caseNumber: 3,
        action: 'ban',
        moderatorId: 'm2',
        automatic: false,
        voided: false,
        createdAt: new Date('2026-01-03'),
      },
      {
        caseNumber: 4,
        action: 'warn',
        moderatorId: 'm1',
        automatic: false,
        voided: true,
        createdAt: new Date('2026-01-04'),
      },
    ]);

    expect(stats.totalActiveCases).toBe(3);
    expect(stats.firstCaseNumber).toBe(1);
    expect(stats.latestCaseNumber).toBe(3);
    expect(stats.byAction.warn).toBe(1);
    expect(stats.byAction.mute).toBe(1);
    expect(stats.byAction.ban).toBe(1);
    expect(stats.byModerator['m1'].total).toBe(2);
    expect(stats.byModerator['m1'].automatic).toBe(1);
  });
});
