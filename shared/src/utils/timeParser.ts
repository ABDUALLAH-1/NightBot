import type { Language } from '../i18n/text.js';
import { latinDigits, normalizeArabic } from './arabic.js';

export interface DurationBounds {
  minMs: number;
  maxMs: number;
}

export interface ParsedDuration {
  durationMs: number;
  remainder: string;
  matchedText: string;
  error?: 'TOO_SHORT' | 'TOO_LONG';
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
const MONTH_MS = 30 * DAY_MS;
const YEAR_MS = 365 * DAY_MS;

export const COMMAND_DURATION_BOUNDS = {
  ban: { minMs: MINUTE_MS, maxMs: 3 * YEAR_MS },
  lock: { minMs: MINUTE_MS, maxMs: WEEK_MS },
  mute: { minMs: MINUTE_MS, maxMs: MONTH_MS },
  muteTimeout: { minMs: MINUTE_MS, maxMs: 28 * DAY_MS },
  purge: { minMs: MINUTE_MS, maxMs: 14 * DAY_MS },
  remindme: { minMs: MINUTE_MS, maxMs: YEAR_MS },
  giveaway: { minMs: MINUTE_MS, maxMs: 60 * DAY_MS },
  poll: { minMs: HOUR_MS, maxMs: 32 * DAY_MS },
  slowmode: { minMs: 0, maxMs: 6 * HOUR_MS },
} as const satisfies Record<string, DurationBounds>;

const UNIT_MS: Record<string, number> = {
  s: 1000,
  sec: 1000,
  secs: 1000,
  second: 1000,
  seconds: 1000,
  m: MINUTE_MS,
  ms: MINUTE_MS,
  min: MINUTE_MS,
  mins: MINUTE_MS,
  minute: MINUTE_MS,
  minutes: MINUTE_MS,
  h: HOUR_MS,
  hs: HOUR_MS,
  hr: HOUR_MS,
  hrs: HOUR_MS,
  hour: HOUR_MS,
  hours: HOUR_MS,
  d: DAY_MS,
  ds: DAY_MS,
  day: DAY_MS,
  days: DAY_MS,
  w: WEEK_MS,
  ws: WEEK_MS,
  wk: WEEK_MS,
  wks: WEEK_MS,
  week: WEEK_MS,
  weeks: WEEK_MS,
  mo: MONTH_MS,
  mos: MONTH_MS,
  mon: MONTH_MS,
  mons: MONTH_MS,
  mth: MONTH_MS,
  mths: MONTH_MS,
  month: MONTH_MS,
  months: MONTH_MS,
  y: YEAR_MS,
  ys: YEAR_MS,
  yr: YEAR_MS,
  yrs: YEAR_MS,
  year: YEAR_MS,
  years: YEAR_MS,
};

const SEGMENT_RE = /^(?:(\d+(?:\.\d+)?)|an?)\s*([a-zA-Z]+)(?:\s*,\s*|\s+|$)/i;

/** Arabic units, spelled the way `normalizeArabic` writes them: [words, words that already mean two]. */
const ARABIC_UNITS: Array<[ms: number, words: string[], dual: string[]]> = [
  [1000, ['ثانيه', 'ثواني', 'ثوان'], ['ثانيتين', 'ثانيتان']],
  [MINUTE_MS, ['دقيقه', 'دقايق', 'دقائق'], ['دقيقتين', 'دقيقتان']],
  [HOUR_MS, ['ساعه', 'ساعات'], ['ساعتين', 'ساعتان']],
  [DAY_MS, ['يوم', 'ايام', 'يوما'], ['يومين', 'يومان']],
  [WEEK_MS, ['اسبوع', 'اسابيع', 'اسبوعا'], ['اسبوعين', 'اسبوعان']],
  [MONTH_MS, ['شهر', 'اشهر', 'شهور', 'شهرا'], ['شهرين', 'شهران']],
  [YEAR_MS, ['سنه', 'سنوات', 'سنين', 'عام', 'اعوام'], ['سنتين', 'سنتان', 'عامين', 'عامان']],
];
/** Single letters are only units right after a number, like "10د". */
const ARABIC_LETTERS: Record<string, number> = { ث: 1000, د: MINUTE_MS, س: HOUR_MS, ي: DAY_MS };
const ARABIC_FRACTIONS: Record<string, number> = { نصف: 0.5, نص: 0.5, ربع: 0.25 };
const ARABIC_SEGMENT_RE =
  /^(?:([\d٠-٩۰-۹]+(?:\.[\d٠-٩۰-۹]+)?)\s*)?([\u0621-\u065F\u0670-\u06D3]+)(?:\s*[,،]\s*|\s+|$)/u;

interface Segment {
  ms: number;
  unitMs: number;
  text: string;
}

function readEnglishSegment(text: string): Segment | null {
  const match = SEGMENT_RE.exec(text);
  const unitMs = match && UNIT_MS[match[2].toLowerCase()];
  if (!match || !unitMs) return null;
  return { ms: Math.round((match[1] ? Number(match[1]) : 1) * unitMs), unitMs, text: match[0] };
}

/** One Arabic part such as "3 ساعات", "يومين", "نصف ساعة" or, after another part, "ونصف". */
function readArabicSegment(text: string, previousUnitMs: number): Segment | null {
  const joiner = previousUnitMs ? (/^و\s*/.exec(text)?.[0] ?? '') : '';
  const match = ARABIC_SEGMENT_RE.exec(text.slice(joiner.length));
  if (!match) return null;
  const word = normalizeArabic(match[2]);
  const quantity = match[1] ? Number(latinDigits(match[1])) : null;
  const whole = joiner + match[0];

  const fraction = quantity === null ? ARABIC_FRACTIONS[word] : undefined;
  if (fraction) {
    const unit = readArabicSegment(text.slice(whole.length), 0);
    if (unit && !joiner) return { ...unit, ms: unit.ms * fraction, text: whole + unit.text };
    return joiner ? { ms: previousUnitMs * fraction, unitMs: previousUnitMs, text: whole } : null;
  }
  if (quantity !== null && ARABIC_LETTERS[word]) {
    return { ms: quantity * ARABIC_LETTERS[word], unitMs: ARABIC_LETTERS[word], text: whole };
  }
  for (const [unitMs, words, dual] of ARABIC_UNITS) {
    if (words.includes(word)) return { ms: Math.round((quantity ?? 1) * unitMs), unitMs, text: whole };
    if (quantity === null && dual.includes(word)) return { ms: 2 * unitMs, unitMs, text: whole };
  }
  return null;
}

export function parseDuration(input: string, bounds?: DurationBounds): ParsedDuration | null {
  let cursor = input.trimStart();
  let totalMs = 0;
  let previousUnitMs = 0;
  const matchedParts: string[] = [];

  while (cursor.length > 0) {
    const segment = readEnglishSegment(cursor) ?? readArabicSegment(cursor, previousUnitMs);
    if (!segment) break;
    totalMs += segment.ms;
    previousUnitMs = segment.unitMs;
    matchedParts.push(segment.text);
    cursor = cursor.slice(segment.text.length);
  }

  if (matchedParts.length === 0) return null;

  let error: ParsedDuration['error'];
  if (bounds) {
    if (totalMs < bounds.minMs) error = 'TOO_SHORT';
    else if (totalMs > bounds.maxMs) error = 'TOO_LONG';
  }

  return {
    durationMs: totalMs,
    remainder: cursor.trim(),
    matchedText: matchedParts.join('').trim(),
    error,
  };
}

const DURATION_UNITS = [
  ['year', YEAR_MS],
  ['month', MONTH_MS],
  ['week', WEEK_MS],
  ['day', DAY_MS],
  ['hour', HOUR_MS],
  ['minute', MINUTE_MS],
  ['second', 1000],
] as const;

function countOf(unit: (typeof DURATION_UNITS)[number][0], count: number, language: Language): string {
  if (language === 'en') return `${count} ${unit}${count === 1 ? '' : 's'}`;
  const text = new Intl.NumberFormat('ar-u-nu-latn', { style: 'unit', unit, unitDisplay: 'long' }).format(count);
  // "لمدة ساعتين", not "ساعتان": durations almost always follow a preposition.
  return count === 2 ? text.replace(/ان$/, 'ين') : text;
}

/** A length of time in words, with its three largest parts. */
export function formatDurationHuman(ms: number, language: Language = 'en'): string {
  let remaining = ms;
  const parts: string[] = [];
  for (const [unit, size] of DURATION_UNITS) {
    if (remaining >= size) {
      const count = Math.floor(remaining / size);
      remaining -= count * size;
      parts.push(countOf(unit, count, language));
    }
    if (parts.length === 3) break;
  }
  if (parts.length === 0) return countOf('second', 0, language);
  return parts.join(language === 'ar' ? ' و' : ', ');
}
