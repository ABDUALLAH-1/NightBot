import { describe, it, expect } from 'vitest';
import {
  computeStarboardWeight,
  shouldBlockStarboardAttachments,
} from '../bot/plugins/starboard.js';
import { evaluateReportThreshold } from '../bot/plugins/reports.js';

describe('Event plugins logic', () => {
  it('computes starboard counts with custom super reaction weight and self-star rules', () => {
    const count = computeStarboardWeight({
      regularUsers: ['u1', 'u2'],
      superUsers: ['u3'],
      authorId: 'u1',
      allowSelfStar: false,
      superReactionWeight: 2,
    });
    // u1 ignored because allowSelfStar=false -> u2 (1) + u3 (2) = 3
    expect(count).toBe(3);

    const withSelf = computeStarboardWeight({
      regularUsers: ['u1', 'u2'],
      superUsers: ['u3'],
      authorId: 'u1',
      allowSelfStar: true,
      superReactionWeight: 2,
    });
    expect(withSelf).toBe(4);
  });

  it('blocks NSFW attachments from leaking into SFW starboard channels', () => {
    expect(shouldBlockStarboardAttachments(true, false)).toBe(true);
    expect(shouldBlockStarboardAttachments(true, true)).toBe(false);
    expect(shouldBlockStarboardAttachments(false, false)).toBe(false);
  });

  it('evaluates report queue threshold and auto-delete threshold cleanly without off-by-one', () => {
    expect(
      evaluateReportThreshold({
        distinctReporterCount: 2,
        requireMultipleReports: true,
        queueThreshold: 3,
        autoDeleteEnabled: true,
        autoDeleteThreshold: 3,
      })
    ).toEqual({ shouldQueue: false, shouldAutoDelete: false });

    expect(
      evaluateReportThreshold({
        distinctReporterCount: 3,
        requireMultipleReports: true,
        queueThreshold: 3,
        autoDeleteEnabled: true,
        autoDeleteThreshold: 3,
      })
    ).toEqual({ shouldQueue: true, shouldAutoDelete: true });
  });
});
