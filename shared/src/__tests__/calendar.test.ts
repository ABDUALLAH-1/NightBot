import { describe, expect, it } from 'vitest';
import { birthdaysOn, clockIn, formatCalendarDay, isCalendarDay, isTimeZone } from '../utils/calendar.js';

describe('the calendar', () => {
  it('knows which days exist', () => {
    expect([isCalendarDay(31, 12), isCalendarDay(29, 2), isCalendarDay(1, 1)]).toEqual([true, true, true]);
    for (const [day, month] of [
      [30, 2],
      [31, 4],
      [0, 1],
      [1, 0],
      [1, 13],
      [1.5, 1],
      [NaN, 1],
    ])
      expect(isCalendarDay(day!, month!)).toBe(false);
  });

  it('reads the clock of the server, not of the bot', () => {
    const now = new Date('2026-12-31T21:30:00Z');
    expect(clockIn('Asia/Riyadh', now)).toEqual({ year: 2027, month: 1, day: 1, hour: 0, date: '2027-01-01' });
    expect(clockIn('America/New_York', now)).toMatchObject({ date: '2026-12-31', hour: 16 });
    expect(isTimeZone('Asia/Riyadh')).toBe(true);
    expect(isTimeZone('Moon/Base')).toBe(false);
  });

  it('celebrates 29 February every year', () => {
    expect(birthdaysOn({ day: 28, month: 2, year: 2027 })).toContainEqual({ day: 29, month: 2 });
    expect(birthdaysOn({ day: 28, month: 2, year: 2028 })).toEqual([{ day: 28, month: 2 }]);
    expect(birthdaysOn({ day: 29, month: 2, year: 2028 })).toEqual([{ day: 29, month: 2 }]);
    expect(birthdaysOn({ day: 28, month: 2, year: 2100 })).toHaveLength(2);
  });

  it('writes days without a year', () => {
    expect(formatCalendarDay({ day: 25, month: 12 }, 'en')).toBe('25 December');
    expect(formatCalendarDay({ day: 29, month: 2 }, 'ar')).toBe('29 فبراير');
  });
});
