import type { AutoSlowmodeManagedChannel } from '@nightbot/shared';

export class AutoSlowmodeController {
  private readonly timestamps = new Map<string, number[]>();

  private key(guildId: string, channelId: string): string {
    return `${guildId}:${channelId}`;
  }

  recordMessage(
    guildId: string,
    channelId: string,
    exempt: boolean,
    timestampMs: number = Date.now()
  ): void {
    if (exempt) return;
    const k = this.key(guildId, channelId);
    const list = this.timestamps.get(k) ?? [];
    list.push(timestampMs);
    // Keep last 500 events max to prevent unbounded memory growth
    if (list.length > 500) {
      list.splice(0, list.length - 500);
    }
    this.timestamps.set(k, list);
  }

  getRecentCount(
    guildId: string,
    channelId: string,
    windowSeconds: number,
    nowMs: number = Date.now()
  ): number {
    const k = this.key(guildId, channelId);
    const cutoff = nowMs - windowSeconds * 1000;
    const pruned = (this.timestamps.get(k) ?? []).filter((t) => t >= cutoff && t <= nowMs);
    this.timestamps.set(k, pruned);
    return pruned.length;
  }

  evaluateChannel(
    guildId: string,
    cfg: AutoSlowmodeManagedChannel,
    currentSlowmodeSec: number,
    nowMs: number = Date.now()
  ): number {
    if (!cfg.enabled) return currentSlowmodeSec;
    const count = this.getRecentCount(guildId, cfg.channelId, cfg.windowSeconds, nowMs);
    const min = Math.max(0, cfg.minSlowmodeSec);
    const max = Math.min(21_600, Math.max(min, cfg.maxSlowmodeSec));
    const step = Math.max(1, cfg.stepSeconds);

    if (cfg.mode === 'fully_managed') {
      const ratio = cfg.messageThreshold > 0 ? count / cfg.messageThreshold : 0;
      const target = Math.round(min + (max - min) * Math.min(1, ratio));
      return Math.max(min, Math.min(max, target));
    }

    if (count >= cfg.messageThreshold) {
      const bumped = Math.max(currentSlowmodeSec, min) + step;
      return Math.min(max, Math.max(min, bumped));
    }

    const lowered = currentSlowmodeSec - step;
    return Math.max(min, Math.min(max, lowered));
  }
}

export const autoSlowmodeController = new AutoSlowmodeController();
