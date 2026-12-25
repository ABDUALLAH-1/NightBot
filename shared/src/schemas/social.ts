import { z } from 'zod';
import { MessagePayloadSchema } from './config.js';

const snowflake = z.string().regex(/^\d{17,21}$/);

export const SOCIAL_LIMITS = { ACCOUNTS: 10 } as const;
export const SOCIAL_PLATFORMS = ['youtube', 'twitch', 'kick'] as const;

/** The form of an account id on each service. Ids go into web addresses, so nothing else is accepted. */
export const ACCOUNT_ID: Record<(typeof SOCIAL_PLATFORMS)[number], RegExp> = {
  youtube: /^UC[\w-]{22}$/,
  twitch: /^\d{1,20}$/,
  kick: /^[a-z0-9_-]{1,25}$/,
};

export const SocialAlertsConfigSchema = z.strictObject({
  accounts: z
    .array(
      z
        .strictObject({
          id: z.string().regex(/^[\w-]{1,40}$/),
          platform: z.enum(SOCIAL_PLATFORMS),
          accountId: z.string().max(40),
          name: z.string().max(80),
          url: z.string().max(200),
          channelId: snowflake.nullable().optional(),
          pingRoleId: snowflake.nullable().optional(),
          message: MessagePayloadSchema,
        })
        .refine((a) => ACCOUNT_ID[a.platform].test(a.accountId), 'This account id is not valid.')
    )
    .max(SOCIAL_LIMITS.ACCOUNTS),
});
