export interface CalendarDay {
  day: number;
  month: number;
}

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** 29 February is a real birthday; which years have it does not matter, because no year is stored. */
export const isCalendarDay = (day: number, month: number): boolean =>
  Number.isInteger(day) && Number.isInteger(month) && day >= 1 && day <= (DAYS_IN_MONTH[month - 1] ?? 0);

export function isTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** The date and hour on a clock in this time zone. */
export function clockIn(timeZone: string, now: Date): CalendarDay & { year: number; hour: number; date: string } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const read = (type: string) => parts.find((p) => p.type === type)?.value ?? '0';
  return {
    year: Number(read('year')),
    month: Number(read('month')),
    day: Number(read('day')),
    hour: Number(read('hour')),
    date: `${read('year')}-${read('month')}-${read('day')}`,
  };
}

const isLeapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** The birthdays celebrated on a date. In years without 29 February, that one is celebrated a day earlier. */
export function birthdaysOn({ day, month, year }: CalendarDay & { year: number }): CalendarDay[] {
  const today = { day, month };
  return day === 28 && month === 2 && !isLeapYear(year) ? [today, { day: 29, month: 2 }] : [today];
}

/** "25 December", without a year. */
export const formatCalendarDay = ({ day, month }: CalendarDay, language: 'en' | 'ar'): string =>
  new Intl.DateTimeFormat(language === 'ar' ? 'ar-u-nu-latn' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
    // 2024 has a 29 February.
  }).format(new Date(Date.UTC(2024, month - 1, day)));
