import { z } from 'zod';
import { MessagePayloadSchema } from './config.js';

const snowflake = z.string().regex(/^\d{17,21}$/);
/** Optional fields arrive as null or '' when staff clear them. */
const optionalSnowflake = snowflake.or(z.literal('')).nullable().optional();

export const SecurityConfigSchema = z.strictObject({
  logChannelId: optionalSnowflake,
  alertRoles: z.array(snowflake).max(20),
  raid: z.strictObject({
    enabled: z.boolean(),
    joins: z.number().int().min(3).max(100),
    windowSec: z.number().int().min(3).max(120),
    quietMinutes: z.number().int().min(1).max(120),
  }),
  honeypot: z.strictObject({ enabled: z.boolean(), channelId: snowflake.nullable() }),
});

export const AntiNukeConfigSchema = z
  .strictObject({
    enabled: z.boolean(),
    limit: z.number().int().min(2).max(100),
    trustedLimit: z.number().int().min(2).max(500),
    windowSec: z.number().int().min(10).max(600),
    trustedUsers: z.array(snowflake).max(50),
  })
  .refine((c) => c.trustedLimit >= c.limit, {
    path: ['trustedLimit'],
    message: 'Trusted Staff need a limit that is not lower than the normal one.',
  });

export const JoinVerificationConfigSchema = z.strictObject({
  method: z.enum(['button', 'website']),
  channelId: optionalSnowflake,
  verifiedRoleId: optionalSnowflake,
  logChannelId: optionalSnowflake,
  promptMessage: MessagePayloadSchema,
  promptButtonLabel: z.string().max(80),
  kickUnverified: z.boolean(),
  kickAfterHours: z.number().int().min(1).max(720),
});
