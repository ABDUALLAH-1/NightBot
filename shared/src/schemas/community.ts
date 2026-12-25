import { z } from 'zod';
import { isTimeZone } from '../utils/calendar.js';
import { MessagePayloadSchema } from './config.js';

const snowflake = z.string().regex(/^\d{17,21}$/);
const optionalSnowflake = snowflake.or(z.literal('')).nullable().optional();
const wholeNumber = (min: number, max: number) => z.number().int().min(min).max(max);

export const GIVEAWAY_LIMITS = {
  RUNNING: 25,
  WINNERS: 20,
  PRIZE: 200,
  DESCRIPTION: 1000,
  BONUS_ROLES: 10,
  BONUS_ENTRIES: 20,
  MIN_MS: 60_000,
  MAX_MS: 60 * 86_400_000,
} as const;

export const GiveawaysConfigSchema = z.strictObject({
  managerRoles: z.array(snowflake).max(20),
  dmWinners: z.boolean(),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
});

export const GiveawayInputSchema = z.strictObject({
  channelId: snowflake,
  prize: z.string().trim().min(1).max(GIVEAWAY_LIMITS.PRIZE),
  description: z.string().trim().max(GIVEAWAY_LIMITS.DESCRIPTION),
  winnerCount: wholeNumber(1, GIVEAWAY_LIMITS.WINNERS),
  durationMs: wholeNumber(GIVEAWAY_LIMITS.MIN_MS, GIVEAWAY_LIMITS.MAX_MS),
  pingRoleId: optionalSnowflake,
  requirements: z.strictObject({
    roleIds: z.array(snowflake).max(10),
    minLevel: wholeNumber(0, 500),
    minAccountDays: wholeNumber(0, 3650),
  }),
  bonusEntries: z
    .array(z.strictObject({ roleId: snowflake, entries: wholeNumber(1, GIVEAWAY_LIMITS.BONUS_ENTRIES) }))
    .max(GIVEAWAY_LIMITS.BONUS_ROLES),
});
export type GiveawayInput = z.infer<typeof GiveawayInputSchema>;

export const BirthdaysConfigSchema = z.strictObject({
  channelId: optionalSnowflake,
  roleId: optionalSnowflake,
  hour: wholeNumber(0, 23),
  timeZone: z.string().max(60).refine(isTimeZone, 'This time zone does not exist.'),
  message: MessagePayloadSchema,
});

export const InviteTrackerConfigSchema = z.strictObject({
  logChannelId: optionalSnowflake,
  minAccountDays: wholeNumber(0, 365),
});

export const MAX_COINS = 1_000_000_000;

export const EconomyConfigSchema = z.strictObject({
  dailyAmount: wholeNumber(0, 100_000),
  chat: z
    .strictObject({
      enabled: z.boolean(),
      min: wholeNumber(0, 1000),
      max: wholeNumber(0, 1000),
      cooldownSec: wholeNumber(0, 600),
    })
    .refine((c) => c.min <= c.max, 'The lowest amount is above the highest.'),
  perLevel: wholeNumber(0, 100_000),
  transfers: z.boolean(),
  minAccountDays: wholeNumber(0, 365),
  ignoredChannels: z.array(z.string().regex(/^\d{17,21}$/)).max(100),
  ignoredRoles: z.array(z.string().regex(/^\d{17,21}$/)).max(100),
  shop: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[\w-]{1,40}$/),
        roleId: optionalSnowflake,
        price: wholeNumber(1, MAX_COINS),
        /** 0 sells the role for good. */
        hours: wholeNumber(0, 8760),
      })
    )
    .max(25),
});
