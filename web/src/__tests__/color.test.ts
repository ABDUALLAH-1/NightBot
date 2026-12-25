import { describe, expect, it } from 'vitest';
import { readableTextColor } from '../lib/color.js';

describe('text on a chosen button color', () => {
  it.each([
    ['#ffffff', '#000000'],
    ['#ffff00', '#000000'],
    ['#3b82f6', '#ffffff'],
    ['#000000', '#ffffff'],
    ['#7f1d1d', '#ffffff'],
    ['not a color', '#ffffff'],
  ])('on %s is %s', (background, text) => {
    expect(readableTextColor(background)).toBe(text);
  });
});
