import { describe, it, expect } from 'vitest';
import {
  parseDuration,
  formatDurationHuman,
  COMMAND_DURATION_BOUNDS,
} from '../utils/timeParser.js';

describe('parseDuration', () => {
  it('parses multi-unit durations with commas and trailing reason text', () => {
    const res = parseDuration('2 hours, 15 minutes Being naughty');
    expect(res).not.toBeNull();
    expect(res!.durationMs).toBe((2 * 60 + 15) * 60_000);
    expect(res!.remainder).toBe('Being naughty');
  });

  it('understands "a" and "an" as 1 for any accepted unit', () => {
    const res = parseDuration('a day, an hour spammer');
    expect(res).not.toBeNull();
    expect(res!.durationMs).toBe(25 * 3_600_000);
    expect(res!.remainder).toBe('spammer');
  });

  it('supports case-insensitive unit aliases like hrs, mins, wks, mos, yrs', () => {
    const res = parseDuration('1Wk 2HRS 30m');
    expect(res).not.toBeNull();
    expect(res!.durationMs).toBe(7 * 86_400_000 + 2 * 3_600_000 + 30 * 60_000);
    expect(res!.remainder).toBe('');
  });

  it('enforces command-specific minimum and maximum duration bounds', () => {
    const tooShort = parseDuration('30s', COMMAND_DURATION_BOUNDS.mute);
    expect(tooShort?.error).toBe('TOO_SHORT');

    const tooLongBan = parseDuration('5 years', COMMAND_DURATION_BOUNDS.ban);
    expect(tooLongBan?.error).toBe('TOO_LONG');

    const validTimeout = parseDuration('28 days', COMMAND_DURATION_BOUNDS.muteTimeout);
    expect(validTimeout?.error).toBeUndefined();
    expect(validTimeout?.durationMs).toBe(28 * 86_400_000);

    const tooLongTimeout = parseDuration('30 days', COMMAND_DURATION_BOUNDS.muteTimeout);
    expect(tooLongTimeout?.error).toBe('TOO_LONG');
  });

  it('returns null when input does not start with a valid duration', () => {
    expect(parseDuration('Permanent ban for hacking')).toBeNull();
  });

  it('formats durations cleanly without expanding 1 hour into 60 minutes', () => {
    expect(formatDurationHuman(3_600_000)).toBe('1 hour');
    expect(formatDurationHuman(90_000_000)).toBe('1 day, 1 hour');
  });
});
