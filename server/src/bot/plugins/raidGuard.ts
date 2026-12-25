import type { SecurityConfig } from '@nightbot/shared';

export interface Raid {
  startedAt: number;
  /** The last moment accounts were still arriving at raid speed. */
  lastWaveAt: number;
  quietMs: number;
  removed: number;
  failed: number;
}

/**
 * Notices a Raid and says which accounts to remove. A Raid ends `quietMinutes` after the last wave, not
 * after the last join: a busy server always has someone joining and would otherwise never get out of it.
 */
export class RaidGuard {
  private readonly joins = new Map<string, Array<{ userId: string; at: number }>>();
  private readonly raids = new Map<string, Raid>();
  private over: Array<{ guildId: string; raid: Raid }> = [];

  join(
    guildId: string,
    userId: string,
    settings: SecurityConfig['raid'],
    now = Date.now()
  ): { remove: string[]; started: boolean; raid: Raid | null } {
    const recent = (this.joins.get(guildId) ?? []).filter((j) => now - j.at < settings.windowSec * 1000);
    recent.push({ userId, at: now });
    this.joins.set(guildId, recent);
    const isWave = recent.length >= settings.joins;

    const raid = this.raids.get(guildId);
    if (raid && now - raid.lastWaveAt < raid.quietMs) {
      if (isWave) raid.lastWaveAt = now;
      return { remove: [userId], started: false, raid };
    }
    if (!isWave) return { remove: [], started: false, raid: null };

    if (raid) this.over.push({ guildId, raid });
    const fresh: Raid = {
      startedAt: recent[0]!.at,
      lastWaveAt: now,
      quietMs: settings.quietMinutes * 60_000,
      removed: 0,
      failed: 0,
    };
    this.raids.set(guildId, fresh);
    return { remove: [...new Set(recent.map((j) => j.userId))], started: true, raid: fresh };
  }

  /** Raids that are over, each returned once. */
  finished(now = Date.now()): Array<{ guildId: string; raid: Raid }> {
    const over = this.over;
    this.over = [];
    for (const [guildId, raid] of this.raids) {
      if (now - raid.lastWaveAt < raid.quietMs) continue;
      this.raids.delete(guildId);
      over.push({ guildId, raid });
    }
    for (const [guildId, joins] of this.joins) {
      if (joins.every((j) => now - j.at > 5 * 60_000)) this.joins.delete(guildId);
    }
    return over;
  }
}
