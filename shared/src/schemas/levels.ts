import { z } from 'zod';
import { MessagePayloadSchema } from './config.js';

const snowflake = z.string().regex(/^\d{17,21}$/);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const wholeNumber = (min: number, max: number) => z.number().int().min(min).max(max);

export const LEVEL_LIMITS = { REWARDS: 50, MAX_LEVEL: 500, MAX_TEXT_XP: 1000, MAX_VOICE_XP: 1000 } as const;
/** The size of every Image Card. The dashboard shrinks uploaded backgrounds to this. */
export const CARD_SIZE = { WIDTH: 934, HEIGHT: 282 } as const;
export const CARD_TEXT_LIMITS = { TITLE: 80, SUBTITLE: 120 } as const;

export const ImageCardStyleSchema = z.strictObject({
  backgroundColor: color,
  backgroundId: z
    .string()
    .regex(/^[0-9a-f]{24}$/)
    .nullable()
    .optional(),
  accentColor: color,
  textColor: color,
});

export const WelcomeCardSchema = z.strictObject({
  enabled: z.boolean(),
  title: z.string().max(CARD_TEXT_LIMITS.TITLE),
  subtitle: z.string().max(CARD_TEXT_LIMITS.SUBTITLE),
  style: ImageCardStyleSchema,
});

export const LevelsConfigSchema = z.strictObject({
  textXp: z
    .strictObject({
      enabled: z.boolean(),
      min: wholeNumber(0, LEVEL_LIMITS.MAX_TEXT_XP),
      max: wholeNumber(0, LEVEL_LIMITS.MAX_TEXT_XP),
      cooldownSec: wholeNumber(0, 600),
    })
    .refine((t) => t.max >= t.min, { path: ['max'], message: 'The highest XP cannot be lower than the lowest XP.' }),
  voiceXp: z.strictObject({ enabled: z.boolean(), perMinute: wholeNumber(0, LEVEL_LIMITS.MAX_VOICE_XP) }),
  ignoredChannels: z.array(snowflake).max(200),
  ignoredRoles: z.array(snowflake).max(50),
  rewards: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[\w-]{1,40}$/),
        level: wholeNumber(1, LEVEL_LIMITS.MAX_LEVEL),
        roleId: snowflake,
      })
    )
    .max(LEVEL_LIMITS.REWARDS),
  announce: z.strictObject({
    where: z.enum(['off', 'same', 'channel', 'dm']),
    channelId: snowflake.nullable().optional(),
    message: MessagePayloadSchema,
    showCard: z.boolean(),
  }),
  card: ImageCardStyleSchema,
  webLeaderboard: z.boolean(),
});
