import { describe, expect, it } from 'vitest';
import { levelProgress, MAX_XP, totalXpForLevel, xpForNextLevel } from '../utils/levels.js';

describe('levels', () => {
  it('need more XP each time', () => {
    expect([0, 1, 2, 10].map(xpForNextLevel)).toEqual([100, 155, 220, 1100]);
    expect(totalXpForLevel(0)).toBe(0);
    expect(totalXpForLevel(3)).toBe(475);
  });

  it('are reached exactly at their XP, not one earlier', () => {
    expect(levelProgress(0)).toEqual({ level: 0, into: 0, needed: 100 });
    expect(levelProgress(99)).toEqual({ level: 0, into: 99, needed: 100 });
    expect(levelProgress(100)).toEqual({ level: 1, into: 0, needed: 155 });
    for (const level of [1, 5, 50, 300]) {
      expect(levelProgress(totalXpForLevel(level)).level).toBe(level);
      expect(levelProgress(totalXpForLevel(level) - 1).level).toBe(level - 1);
    }
  });

  it('survive impossible numbers', () => {
    expect(levelProgress(-5).level).toBe(0);
    expect(levelProgress(Number.MAX_SAFE_INTEGER)).toEqual(levelProgress(MAX_XP));
  });
});
