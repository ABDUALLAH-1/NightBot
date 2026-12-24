import type { BanAppealConfig } from '@nightbot/shared';
import type { Guild } from 'discord.js';
import { BanAppealModel } from '../db/models/Community.js';
import { resolveVariables } from './variableEngine.js';

const DAY_MS = 86_400_000;
const REVIEWS_CONSIDERED = 1000;

/** How long recent appeals took to be reviewed, in whole days (at least 1). */
export async function averageTurnaroundDays(guildId: string, fallbackDays: number): Promise<number> {
  const reviewed = await BanAppealModel.find({ guildId, reviewedAt: { $ne: null } })
    .sort({ reviewedAt: -1 })
    .limit(REVIEWS_CONSIDERED)
    .select('createdAt reviewedAt')
    .lean<Array<{ createdAt: Date; reviewedAt: Date }>>();
  if (reviewed.length === 0) return fallbackDays;
  const total = reviewed.reduce((sum, a) => sum + (a.reviewedAt.getTime() - a.createdAt.getTime()), 0);
  return Math.max(1, Math.ceil(total / reviewed.length / DAY_MS));
}

/** The appeal page texts with their variables filled in. */
export async function appealAppearance(
  guild: Guild,
  cfg: Pick<BanAppealConfig, 'appearance' | 'turnaroundMode' | 'turnaroundDays'>
): Promise<BanAppealConfig['appearance']> {
  const days =
    cfg.turnaroundMode === 'automatic' ? await averageTurnaroundDays(guild.id, cfg.turnaroundDays) : cfg.turnaroundDays;
  const fill = async (text: string | undefined) =>
    text &&
    (
      await resolveVariables(text.replaceAll('{appealTurnover}', String(days)), {
        scope: 'ban_appeal',
        guild: { id: guild.id, name: guild.name, memberCount: guild.memberCount },
      })
    ).text;
  return {
    ...cfg.appearance,
    title: await fill(cfg.appearance.title),
    description: await fill(cfg.appearance.description),
  };
}
