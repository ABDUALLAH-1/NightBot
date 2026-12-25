import { describe, expect, it } from 'vitest';
import { FASTEST_MS, NightNewsPace, SLOWEST_MS } from '../services/nightNewsPace.js';

const MIN = 60_000;

describe('the NightNews pace', () => {
  it('gets faster while DMs go through, down to a limit', () => {
    const pace = new NightNewsPace();
    let now = 0;
    pace.sent(now);
    const first = pace.waitFor(now);
    for (let i = 0; i < 200; i++) pace.sent((now += 5_000));
    expect(pace.waitFor(now)).toBeLessThan(first);
    expect(pace.waitFor(now)).toBe(FASTEST_MS);
  });

  it('waits as long as Discord says, and is slower afterwards', () => {
    const pace = new NightNewsPace();
    pace.sent(0);
    const before = pace.waitFor(0);
    pace.limited(0, 8_000);
    expect(pace.waitFor(0)).toBe(8_000);
    pace.sent(8_000);
    expect(pace.waitFor(8_000)).toBeGreaterThan(before);
  });

  it('never gets slower than its slowest speed', () => {
    const pace = new NightNewsPace();
    for (let i = 0; i < 30; i++) pace.limited(0, 0);
    pace.sent(0);
    // One DM that goes through already makes it a little faster again.
    expect(pace.waitFor(0)).toBe(SLOWEST_MS * 0.95);
  });

  it('rests longer each time Discord refuses new DMs', () => {
    const pace = new NightNewsPace();
    pace.refused(0);
    expect(pace.waitFor(0)).toBe(10 * MIN);
    expect(pace.restingUntil(0)).toBe(10 * MIN);
    pace.refused(10 * MIN);
    expect(pace.waitFor(10 * MIN)).toBe(20 * MIN);
    for (let i = 0; i < 20; i++) pace.refused(0);
    expect(pace.waitFor(0)).toBe(360 * MIN);
  });

  it('forgets refusals after many DMs went through', () => {
    const pace = new NightNewsPace();
    pace.refused(0);
    pace.refused(0);
    let now = 30 * MIN;
    for (let i = 0; i < 500; i++) pace.sent((now += 5_000));
    pace.refused(now);
    expect(pace.waitFor(now)).toBe(10 * MIN);
  });
});
