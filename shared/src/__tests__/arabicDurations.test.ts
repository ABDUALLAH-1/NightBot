import { describe, expect, it } from 'vitest';
import { formatDurationHuman, parseDuration } from '../utils/timeParser.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('durations in Arabic', () => {
  it.each([
    ['10 دقائق', 10 * MINUTE],
    ['10د', 10 * MINUTE],
    ['ساعة', HOUR],
    ['ساعتين', 2 * HOUR],
    ['3 ساعات', 3 * HOUR],
    ['يوم', DAY],
    ['يومين', 2 * DAY],
    ['٣ أيام', 3 * DAY],
    ['3 ايام', 3 * DAY],
    ['أسبوع', 7 * DAY],
    ['أسبوعين', 14 * DAY],
    ['شهر', 30 * DAY],
    ['سنة', 365 * DAY],
    ['30 ثانية', 30_000],
    ['يوم و 3 ساعات', DAY + 3 * HOUR],
    ['يوم و3 ساعات', DAY + 3 * HOUR],
    ['نصف ساعة', 30 * MINUTE],
    ['ربع ساعة', 15 * MINUTE],
    ['ساعة ونصف', 90 * MINUTE],
  ])('reads "%s"', (text, ms) => {
    expect(parseDuration(text)?.durationMs).toBe(ms);
  });

  it('keeps the reason after the duration', () => {
    expect(parseDuration('10 دقائق إزعاج الأعضاء')).toMatchObject({
      durationMs: 10 * MINUTE,
      remainder: 'إزعاج الأعضاء',
    });
    expect(parseDuration('يومين وعد كاذب')?.remainder).toBe('وعد كاذب');
  });

  it('does not mistake ordinary words for a duration', () => {
    expect(parseDuration('دعاية')).toBeNull();
    expect(parseDuration('سب')).toBeNull();
    expect(parseDuration('د')).toBeNull();
    expect(parseDuration('سبام')).toBeNull();
  });

  it('still reads English the same way', () => {
    expect(parseDuration('1d 2h spam')).toMatchObject({ durationMs: DAY + 2 * HOUR, remainder: 'spam' });
    expect(parseDuration('an hour')?.durationMs).toBe(HOUR);
  });

  it('writes Arabic durations with the right plural', () => {
    expect(formatDurationHuman(HOUR, 'ar')).toBe('ساعة');
    expect(formatDurationHuman(2 * HOUR, 'ar')).toBe('ساعتين');
    expect(formatDurationHuman(3 * HOUR, 'ar')).toBe('3 ساعات');
    expect(formatDurationHuman(11 * MINUTE, 'ar')).toBe('11 دقيقة');
    expect(formatDurationHuman(DAY + 3 * HOUR, 'ar')).toBe('يوم و3 ساعات');
    expect(formatDurationHuman(0, 'ar')).toBe('0 ثانية');
    expect(formatDurationHuman(DAY + 3 * HOUR)).toBe('1 day, 3 hours');
  });
});
