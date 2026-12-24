export type DurationUnit = 'minutes' | 'hours' | 'days';

export const DURATION_UNIT_MS: Record<DurationUnit, number> = {
  minutes: 60_000,
  hours: 3_600_000,
  days: 86_400_000,
};

/** Picks the largest unit that shows the duration as a whole number. */
export function splitDuration(ms: number | null | undefined): { value: number | null; unit: DurationUnit } {
  if (!ms) return { value: null, unit: 'minutes' };
  for (const unit of ['days', 'hours'] as const) {
    if (ms % DURATION_UNIT_MS[unit] === 0) return { value: ms / DURATION_UNIT_MS[unit], unit };
  }
  return { value: Math.round(ms / DURATION_UNIT_MS.minutes), unit: 'minutes' };
}

export function joinDuration(raw: string, unit: DurationUnit): number | null {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value * DURATION_UNIT_MS[unit] : null;
}
