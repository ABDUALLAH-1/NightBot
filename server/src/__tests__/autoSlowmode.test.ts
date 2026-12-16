import { describe, it, expect } from 'vitest';
import { AutoSlowmodeController } from '../bot/plugins/autoSlowmode.js';

describe('AutoSlowmodeController', () => {
  it('increases slowmode when threshold is exceeded and lowers after quiet interval within min/max bounds', () => {
    const ctrl = new AutoSlowmodeController();
    const cfg = {
      channelId: 'ch1',
      mode: 'threshold' as const,
      messageThreshold: 3,
      windowSeconds: 10,
      minSlowmodeSec: 2,
      maxSlowmodeSec: 30,
      stepSeconds: 5,
      enabled: true,
    };

    const t0 = 100_000;
    ctrl.recordMessage('g1', 'ch1', false, t0);
    ctrl.recordMessage('g1', 'ch1', false, t0 + 100);
    ctrl.recordMessage('g1', 'ch1', false, t0 + 200);
    ctrl.recordMessage('g1', 'ch1', false, t0 + 300);

    const up = ctrl.evaluateChannel('g1', cfg, 2, t0 + 500);
    expect(up).toBeGreaterThan(2);
    expect(up).toBeLessThanOrEqual(30);

    // After quiet period, slowmode steps down but never below minSlowmodeSec
    const down = ctrl.evaluateChannel('g1', cfg, 7, t0 + 60_000);
    expect(down).toBeLessThan(7);
    expect(down).toBeGreaterThanOrEqual(2);
  });

  it('ignores messages from bots or members who bypass slowmode', () => {
    const ctrl = new AutoSlowmodeController();
    ctrl.recordMessage('g1', 'ch1', true, 1000);
    ctrl.recordMessage('g1', 'ch1', true, 1100);
    expect(ctrl.getRecentCount('g1', 'ch1', 10, 1200)).toBe(0);
  });
});
