import { describe, it, expect } from 'vitest';
import { computeNextRecurringRun, isStickyReminderAtBottom } from '../scheduler/taskScheduler.js';

describe('TaskScheduler helpers', () => {
  it('computes next recurring run honoring interval and allowed days of week', () => {
    // 2026-12-11 is Friday (day 5). Allow only Sunday (0).
    const base = new Date('2026-12-11T12:00:00.000Z');
    const next = computeNextRecurringRun(base, 1, 'days', [0]);
    expect(next.getUTCDay()).toBe(0);
    expect(next.getTime()).toBeGreaterThan(base.getTime());
  });

  it('skips resending sticky reminder when last message in channel is already the reminder', () => {
    expect(isStickyReminderAtBottom('sticky_if_not_bottom', 'msg1', 'msg1')).toBe(true);
    expect(isStickyReminderAtBottom('sticky_if_not_bottom', 'msg1', 'msg2')).toBe(false);
    expect(isStickyReminderAtBottom('always_delete_resend', 'msg1', 'msg1')).toBe(false);
  });
});
