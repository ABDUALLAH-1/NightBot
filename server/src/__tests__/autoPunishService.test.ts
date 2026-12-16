import { describe, it, expect } from 'vitest';
import { evaluateAutoPunish } from '../services/autoPunishService.js';

describe('AutoPunishService', () => {
  it('evaluates points mode within optional timeframe and triggers highest matching rule', () => {
    const now = Date.now();
    const res = evaluateAutoPunish(
      {
        enabled: true,
        mode: 'points',
        pointValues: { warn: 2, mute: 4, kick: 6, softban: 8, ban: 10 },
        rules: [
          {
            id: 'r1',
            threshold: 4,
            timeframeMs: 7 * 86_400_000,
            action: 'mute',
            durationMs: 3_600_000,
            reason: 'Accumulated 4+ points in 7d',
          },
          {
            id: 'r2',
            threshold: 10,
            timeframeMs: null,
            action: 'ban',
            durationMs: null,
            reason: 'Accumulated 10+ total points',
          },
        ],
      },
      [
        { action: 'warn', voided: false, automatic: false, createdAt: new Date(now - 2 * 86_400_000) },
        { action: 'warn', voided: false, automatic: false, createdAt: new Date(now - 1 * 86_400_000) },
        { action: 'mute', voided: true, automatic: false, createdAt: new Date(now - 1000) },
      ],
      now
    );

    expect(res?.rule.id).toBe('r1');
    expect(res?.currentScore).toBe(4);
  });

  it('evaluates thresholds mode tracking either specific action or all moderations', () => {
    const now = Date.now();
    const res = evaluateAutoPunish(
      {
        enabled: true,
        mode: 'thresholds',
        pointValues: { warn: 1, mute: 2, kick: 3, softban: 4, ban: 5 },
        rules: [
          {
            id: 'th1',
            trackAction: 'warn',
            threshold: 3,
            timeframeMs: 86_400_000,
            action: 'kick',
            durationMs: null,
            reason: '3 warns in 24h',
          },
        ],
      },
      [
        { action: 'warn', voided: false, automatic: false, createdAt: new Date(now - 10_000) },
        { action: 'warn', voided: false, automatic: false, createdAt: new Date(now - 5_000) },
        { action: 'warn', voided: false, automatic: true, createdAt: new Date(now - 1_000) },
      ],
      now
    );

    expect(res?.rule.id).toBe('th1');
    expect(res?.rule.action).toBe('kick');
  });
});
