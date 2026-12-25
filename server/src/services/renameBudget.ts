/** Discord allows this many renames of one channel in this time. One more waits for minutes. */
const RENAMES = 2;
const WINDOW_MS = 10 * 60_000;

const renamedAt = new Map<string, number[]>();

const recent = (channelId: string, now: number) =>
  (renamedAt.get(channelId) ?? []).filter((at) => now - at < WINDOW_MS);

/** When this channel can be renamed again, or null when it can be renamed now. */
export function renameBlockedUntil(channelId: string, now = Date.now()): number | null {
  const times = recent(channelId, now);
  return times.length < RENAMES ? null : times[0]! + WINDOW_MS;
}

/** Call before renaming. */
export function noteRename(channelId: string, now = Date.now()): void {
  renamedAt.set(channelId, [...recent(channelId, now), now]);
}

export function forgetRenames(now = Date.now()): void {
  for (const id of renamedAt.keys()) if (recent(id, now).length === 0) renamedAt.delete(id);
}
