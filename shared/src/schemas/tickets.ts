import { z } from 'zod';
import { DISCORD_LIMITS } from '../constants/limits.js';
import { MessagePayloadSchema } from './config.js';

const snowflake = z.string().regex(/^\d{17,21}$/);
const optionalSnowflake = snowflake.or(z.literal('')).nullable().optional();
/** Ids end up in Discord button ids, which allow 100 characters in all. */
const itemId = z.string().regex(/^[\w-]{1,40}$/);
const hasUniqueIds = (items: Array<{ id: string }>) => new Set(items.map((i) => i.id)).size === items.length;

export const TICKET_LIMITS = { TYPES: 15, PANELS: 10, QUESTIONS: 5, OPENING_TEXT: 1500 } as const;

const QuestionSchema = z.strictObject({
  id: itemId,
  type: z.enum(['short', 'paragraph', 'dropdown', 'checkbox', 'radio', 'file_upload']),
  label: z.string().min(1).max(45),
  placeholder: z.string().max(100).optional(),
  required: z.boolean(),
  allowMultiple: z.boolean().optional(),
  options: z.array(z.string().min(1).max(100)).max(25).optional(),
});

const TicketTypeSchema = z.strictObject({
  id: itemId,
  name: z.string().trim().min(1).max(DISCORD_LIMITS.BUTTON_MAX_LABEL),
  emoji: z.string().max(128).optional(),
  style: z.enum(['blurple', 'grey', 'green', 'red']),
  categoryId: optionalSnowflake,
  staffRoles: z.array(snowflake).max(20),
  pingStaff: z.boolean(),
  openingText: z.string().max(TICKET_LIMITS.OPENING_TEXT),
  questions: z.array(QuestionSchema).max(TICKET_LIMITS.QUESTIONS).refine(hasUniqueIds),
});

const TicketPanelSchema = z.strictObject({
  id: itemId,
  channelId: optionalSnowflake,
  typeIds: z.array(itemId).max(TICKET_LIMITS.TYPES),
  message: MessagePayloadSchema,
});

export const TicketsConfigSchema = z.strictObject({
  types: z.array(TicketTypeSchema).max(TICKET_LIMITS.TYPES).refine(hasUniqueIds),
  panels: z.array(TicketPanelSchema).max(TICKET_LIMITS.PANELS).refine(hasUniqueIds),
  transcriptChannelId: optionalSnowflake,
  sendTranscriptToMember: z.boolean(),
  membersCanClose: z.boolean(),
  blockedRoles: z.array(snowflake).max(50),
});
