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

export function parseDuration(input: string, bounds?: DurationBounds): ParsedDuration | null {
  let cursor = input.trimStart();
  let totalMs = 0;
  let matchedSegments = 0;
  const matchedParts: string[] = [];

  while (cursor.length > 0) {
    const match = SEGMENT_RE.exec(cursor);
    if (!match) break;

    const rawUnit = match[2].toLowerCase();
    const unitMs = UNIT_MS[rawUnit];
    if (!unitMs) break;

    const qty = match[1] ? Number(match[1]) : 1;
    if (!Number.isFinite(qty) || qty < 0) break;

    totalMs += Math.round(qty * unitMs);
    matchedSegments++;
    matchedParts.push(match[0]);
    cursor = cursor.slice(match[0].length);
  }

  if (matchedSegments === 0) return null;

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

export function formatDurationHuman(ms: number): string {
  if (ms <= 0) return '0 seconds';
  const units: Array<[string, number]> = [
    ['year', YEAR_MS],
    ['month', MONTH_MS],
    ['week', WEEK_MS],
    ['day', DAY_MS],
    ['hour', HOUR_MS],
    ['minute', MINUTE_MS],
    ['second', 1000],
  ];

  let remaining = ms;
  const parts: string[] = [];
  for (const [label, size] of units) {
    if (remaining >= size) {
      const count = Math.floor(remaining / size);
      remaining -= count * size;
      parts.push(`${count} ${label}${count === 1 ? '' : 's'}`);
    }
    if (parts.length === 3) break;
  }
  return parts.join(', ') || '0 seconds';
}
