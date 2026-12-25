import { z } from 'zod';

const snowflake = z.string().regex(/^\d{17,21}$/);
const optionalSnowflake = snowflake.nullable().optional();
const itemId = z.string().regex(/^[\w-]{1,40}$/);

export const VOICE_LIMITS = { CREATORS: 5, COUNTERS: 10, NAME: 100, USERS: 99 } as const;
export const COUNTER_KINDS = ['members', 'online', 'voice', 'boosts', 'role'] as const;

export const VoiceConfigSchema = z.strictObject({
  creators: z
    .array(
      z.strictObject({
        id: itemId,
        channelId: optionalSnowflake,
        categoryId: optionalSnowflake,
        nameTemplate: z.string().trim().min(1).max(VOICE_LIMITS.NAME),
        userLimit: z.number().int().min(0).max(VOICE_LIMITS.USERS),
      })
    )
    .max(VOICE_LIMITS.CREATORS),
  counters: z
    .array(
      z.strictObject({
        id: itemId,
        channelId: optionalSnowflake,
        kind: z.enum(COUNTER_KINDS),
        roleId: optionalSnowflake,
        template: z
          .string()
          .trim()
          .max(VOICE_LIMITS.NAME)
          .refine((t) => t.includes('{count}'), 'The name of a counter needs {count} where the number goes.'),
      })
    )
    .max(VOICE_LIMITS.COUNTERS),
});
