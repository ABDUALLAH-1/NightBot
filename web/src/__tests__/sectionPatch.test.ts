import { describe, expect, it } from 'vitest';
import { buildSectionPatch } from '../lib/sectionPatch.js';

describe('buildSectionPatch', () => {
  it('sends null for a picker that was cleared, because JSON drops undefined', () => {
    const saved: { channelId?: string; emoji: string } = { channelId: '333333333333333333', emoji: '⭐' };
    const patch = buildSectionPatch(saved, { channelId: undefined, emoji: '⭐' });
    expect(JSON.parse(JSON.stringify(patch))).toEqual({ channelId: null, emoji: '⭐' });
  });

  it('sends null for a key that is gone', () => {
    expect(buildSectionPatch({ a: 1, b: 2 }, { a: 1 } as never)).toEqual({ a: 1, b: null });
  });

  it('leaves never-set pickers out', () => {
    const patch = buildSectionPatch({ emoji: '⭐' } as { emoji: string; channelId?: string }, {
      emoji: '🌟',
      channelId: undefined,
    });
    expect(JSON.stringify(patch)).toBe('{"emoji":"🌟"}');
  });
});
