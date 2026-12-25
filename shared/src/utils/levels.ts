/** Far beyond what anyone can earn; it keeps every sum exact. */
export const MAX_XP = 1_000_000_000;

/** XP needed to get from this level to the next one. */
export const xpForNextLevel = (level: number): number => 5 * level * level + 50 * level + 100;

export interface LevelProgress {
  level: number;
  /** XP earned since reaching this level. */
  into: number;
  /** XP between this level and the next one. */
  needed: number;
}

export function levelProgress(xp: number): LevelProgress {
  let into = Math.min(MAX_XP, Math.max(0, Math.floor(xp)));
  let level = 0;
  while (into >= xpForNextLevel(level)) into -= xpForNextLevel(level++);
  return { level, into, needed: xpForNextLevel(level) };
}

/** All the XP a member needs to reach a level from zero. */
export function totalXpForLevel(level: number): number {
  let total = 0;
  for (let l = 0; l < level; l++) total += xpForNextLevel(l);
  return total;
}
