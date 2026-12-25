const START_MS = 1_000;
/** Closed DMs count towards Discord's 10,000 refused requests per 10 minutes. This stays far below that. */
export const FASTEST_MS = 250;
export const SLOWEST_MS = 30_000;
const FIRST_REST_MS = 10 * 60_000;
const LONGEST_REST_MS = 6 * 3_600_000;
/** After this many DMs without trouble, the next refusal counts as the first one again. */
const CALM_AFTER = 500;

/** Decides how long NightNews waits between DMs. There is one bot account, so there is one pace for all servers. */
export class NightNewsPace {
  private gapMs = START_MS;
  private nextAt = 0;
  private restUntil = 0;
  private refusals = 0;
  private calm = 0;

  waitFor(now: number): number {
    return Math.max(0, this.nextAt - now, this.restUntil - now);
  }

  /** When sending goes on, if Discord refused new DMs. */
  restingUntil(now: number): number | null {
    return this.restUntil > now ? this.restUntil : null;
  }

  sent(now: number): void {
    this.gapMs = Math.max(FASTEST_MS, this.gapMs * 0.95);
    this.nextAt = now + this.gapMs;
    if (++this.calm >= CALM_AFTER) this.refusals = 0;
  }

  /** Discord's normal rate limit was reached. */
  limited(now: number, retryAfterMs: number): void {
    this.gapMs = Math.min(SLOWEST_MS, this.gapMs * 2);
    this.nextAt = Math.max(this.nextAt, now + retryAfterMs);
  }

  /** Discord said that DMs are opened too fast. Going on would get the bot blocked. */
  refused(now: number): void {
    this.refusals++;
    this.calm = 0;
    this.gapMs = Math.min(SLOWEST_MS, Math.max(2 * START_MS, this.gapMs * 2));
    this.restUntil = now + Math.min(LONGEST_REST_MS, FIRST_REST_MS * 2 ** (this.refusals - 1));
  }
}
