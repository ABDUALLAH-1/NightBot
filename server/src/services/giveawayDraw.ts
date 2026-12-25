import { randomBytes } from 'node:crypto';

/** A number above 0 and below 1 that nobody can predict, unlike Math.random. */
function secureRandom(): number {
  return (randomBytes(6).readUIntBE(0, 6) + 0.5) / 2 ** 48;
}

/**
 * Puts everyone in a random order for winning. Someone with three chances is three times as likely to be
 * ahead of someone with one, but is in the list only once, so nobody can win twice.
 */
export function drawOrder(
  entries: ReadonlyArray<{ userId: string; chances: number }>,
  random: () => number = secureRandom
): string[] {
  return entries
    .map(({ userId, chances }) => ({ userId, key: Math.log(random()) / Math.max(1, chances) }))
    .sort((a, b) => b.key - a.key)
    .map(({ userId }) => userId);
}
