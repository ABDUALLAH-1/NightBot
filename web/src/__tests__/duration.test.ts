import { describe, expect, it } from 'vitest';
import { joinDuration, splitDuration } from '../lib/duration.js';

describe('duration fields', () => {
  it.each([
    [3_600_000, { value: 1, unit: 'hours' }],
    [5_400_000, { value: 90, unit: 'minutes' }],
    [2 * 86_400_000, { value: 2, unit: 'days' }],
    [null, { value: null, unit: 'minutes' }],
    [undefined, { value: null, unit: 'minutes' }],
  ] as const)('%s is shown as %o', (ms, shown) => {
    expect(splitDuration(ms)).toEqual(shown);
  });

  it('an empty or zero amount means "not set"', () => {
    expect(joinDuration('', 'hours')).toBeNull();
    expect(joinDuration('0', 'hours')).toBeNull();
    expect(joinDuration('2', 'hours')).toBe(7_200_000);
  });
});
