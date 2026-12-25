import { z } from 'zod';
import { DISCORD_LIMITS } from '../constants/limits.js';
import type { ComponentsV2Block, ComponentsV2Button, ComponentsV2InnerBlock } from '../types/domain.js';
import { MessagePayloadSchema } from './config.js';

const snowflake = z.string().regex(/^\d{17,21}$/);
const wholeNumber = (min: number, max: number) => z.number().int().min(min).max(max);

export const NIGHT_NEWS_LIMITS = {
  NAME: 100,
  /** Room for a ping above the text of the channel post. */
  TEXT: 1900,
  SUBSCRIBER_ROLES: 10,
  ROLES: 20,
  /** Drafts, planned and running Issues of one server together. */
  OPEN_ISSUES: 50,
  MAX_PER_MINUTE: 240,
  /** NightBot adds a row with two buttons under every DM. */
  ADDED_COMPONENTS: 3,
} as const;

export const NIGHT_NEWS_REPEAT_UNITS = ['hours', 'days', 'weeks', 'months'] as const;

export const NightNewsConfigSchema = z.strictObject({
  subscriberRoles: z.array(snowflake).max(NIGHT_NEWS_LIMITS.SUBSCRIBER_ROLES),
  button: z.strictObject({
    label: z.string().trim().max(DISCORD_LIMITS.BUTTON_MAX_LABEL),
    style: z.enum(['blurple', 'grey', 'green', 'red']),
  }),
  inviteText: z.string().trim().max(1500),
  confirmText: z.string().trim().max(1000),
  showIn: z.strictObject({ welcome: z.boolean(), joinVerification: z.boolean() }),
  speed: z.strictObject({
    mode: z.enum(['auto', 'fixed']),
    perMinute: wholeNumber(1, NIGHT_NEWS_LIMITS.MAX_PER_MINUTE),
  }),
});

const innerBlocks = (blocks: ComponentsV2Block[]): ComponentsV2InnerBlock[] =>
  blocks.flatMap((b) => (b.type === 'container' ? b.items : [b]));

const buttonsOf = (block: ComponentsV2InnerBlock): ComponentsV2Button[] => {
  if (block.type === 'button_row') return block.buttons;
  return block.type === 'section' && block.accessory?.kind === 'button' ? [block.accessory.button] : [];
};

const partsOf = (block: ComponentsV2InnerBlock): number => {
  if (block.type === 'button_row') return 1 + block.buttons.length;
  // A gallery is one component to Discord, but its pictures are counted here too, to be on the safe side.
  if (block.type === 'media_gallery') return 1 + block.items.length;
  return block.type === 'section' ? 1 + block.texts.length + (block.accessory ? 1 : 0) : 1;
};

const textOf = (block: ComponentsV2InnerBlock): string => {
  if (block.type === 'text_display') return block.content;
  return block.type === 'section' ? block.texts.join('') : '';
};

const NightNewsMessageSchema = MessagePayloadSchema.superRefine((message, ctx) => {
  const refuse = (text: string) => ctx.addIssue({ code: 'custom', message: text });
  if (message.mode === 'components_v2') {
    const blocks = message.componentsV2 ?? [];
    const inner = innerBlocks(blocks);
    if (inner.length === 0) return refuse('Write the message first.');
    const parts = blocks.filter((b) => b.type === 'container').length + inner.reduce((n, b) => n + partsOf(b), 0);
    if (parts > DISCORD_LIMITS.COMPONENTS_V2_MAX_COMPONENTS - NIGHT_NEWS_LIMITS.ADDED_COMPONENTS) {
      return refuse('This message has too many parts. Remove some.');
    }
    if (inner.map(textOf).join('').length > DISCORD_LIMITS.COMPONENTS_V2_MAX_TEXT_CHARS) {
      return refuse('This message is too long.');
    }
    if (inner.flatMap(buttonsOf).some((b) => b.kind !== 'link')) return refuse('Only link buttons work in DMs.');
    return;
  }
  if (message.interactionButton) return refuse('Only link buttons work in DMs.');
  const e = message.mode === 'embed' ? message.embed : undefined;
  const inEmbed = [
    e?.title,
    e?.description,
    e?.authorName,
    e?.footerText,
    ...(e?.fields ?? []).map((f) => f.name + f.value),
  ];
  if (!message.content?.trim() && !inEmbed.some((text) => text?.trim()) && !e?.imageUrl && !e?.thumbnailUrl) {
    return refuse('Write the message first.');
  }
  if ((message.content?.length ?? 0) > NIGHT_NEWS_LIMITS.TEXT) {
    return refuse('The text can have at most 1900 characters.');
  }
  if (inEmbed.join('').length > DISCORD_LIMITS.EMBED_TOTAL_CHARS) refuse('This message is too long.');
});

export const NightNewsAudienceSchema = z
  .strictObject({
    kind: z.enum(['all', 'roles']),
    /** One of these is enough. */
    requiredRoles: z.array(snowflake).max(NIGHT_NEWS_LIMITS.ROLES),
    excludedRoles: z.array(snowflake).max(NIGHT_NEWS_LIMITS.ROLES),
  })
  .refine((a) => a.kind === 'all' || a.requiredRoles.length > 0, 'Pick at least one role.');
export type NightNewsAudience = z.infer<typeof NightNewsAudienceSchema>;

export const NightNewsIssueInputSchema = z.strictObject({
  name: z.string().trim().min(1).max(NIGHT_NEWS_LIMITS.NAME),
  message: NightNewsMessageSchema,
  audience: NightNewsAudienceSchema,
  channelPost: z
    .strictObject({
      enabled: z.boolean(),
      channelId: snowflake.nullable(),
      ping: z.enum(['none', 'everyone', 'role']),
      pingRoleId: snowflake.nullable(),
      subscribeButton: z.boolean(),
    })
    .refine((p) => !p.enabled || p.channelId, 'Pick a channel for the post.')
    .refine((p) => !p.enabled || p.ping !== 'role' || p.pingRoleId, 'Pick the role to ping.'),
  schedule: z
    .strictObject({
      mode: z.enum(['now', 'at', 'repeat']),
      /** The date to send, or the first one when it repeats (empty means now). */
      at: z.iso.datetime().nullable(),
      every: wholeNumber(1, 365),
      unit: z.enum(NIGHT_NEWS_REPEAT_UNITS),
    })
    .refine((s) => s.mode !== 'at' || s.at, 'Pick a date and time.'),
});
export type NightNewsIssueInput = z.infer<typeof NightNewsIssueInputSchema>;
