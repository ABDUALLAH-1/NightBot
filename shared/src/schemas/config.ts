import { z } from 'zod';
import { AUTO_REPLY_TRIGGERS } from '../constants/autoReply.js';
import { APPEAL_QUESTION_TYPES, FORM_QUESTION_TYPES, FORM_VALIDATION_RULES } from '../constants/forms.js';
import { DISCORD_LIMITS, NIGHTBOT_BRAND } from '../constants/limits.js';

const urlString = z.string().max(DISCORD_LIMITS.EMBED_MAX_URL).url().or(z.literal(''));

export const EmbedFieldSchema = z.object({
  name: z.string().min(1).max(DISCORD_LIMITS.EMBED_MAX_FIELD_NAME),
  value: z.string().min(1).max(DISCORD_LIMITS.EMBED_MAX_FIELD_VALUE),
  inline: z.boolean().optional(),
});

export const EmbedPayloadSchema = z.object({
  title: z.string().max(DISCORD_LIMITS.EMBED_MAX_TITLE).optional(),
  titleUrl: urlString.optional(),
  description: z.string().max(DISCORD_LIMITS.EMBED_MAX_DESCRIPTION).optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  authorName: z.string().max(DISCORD_LIMITS.EMBED_MAX_AUTHOR_NAME).optional(),
  authorUrl: urlString.optional(),
  authorIconUrl: urlString.optional(),
  thumbnailUrl: urlString.optional(),
  imageUrl: urlString.optional(),
  footerText: z.string().max(DISCORD_LIMITS.EMBED_MAX_FOOTER_TEXT).optional(),
  footerIconUrl: urlString.optional(),
  timestamp: z.boolean().optional(),
  fields: z.array(EmbedFieldSchema).max(DISCORD_LIMITS.EMBED_MAX_FIELDS).optional(),
});

export const ComponentsV2ButtonSchema = z.object({
  kind: z.enum(['link', 'role', 'interaction']),
  label: z.string().max(DISCORD_LIMITS.BUTTON_MAX_LABEL).optional(),
  emoji: z.string().max(128).optional(),
  style: z.enum(['blurple', 'grey', 'green', 'red']).optional(),
  url: z.string().max(DISCORD_LIMITS.BUTTON_MAX_URL).optional(),
  roleId: z.string().optional(),
  interactionId: z.string().optional(),
});

export const ComponentsV2TextDisplaySchema = z.object({
  type: z.literal('text_display'),
  content: z.string().max(DISCORD_LIMITS.COMPONENTS_V2_MAX_TEXT_CHARS),
});

export const ComponentsV2SectionSchema = z.object({
  type: z.literal('section'),
  texts: z.array(z.string()).min(1).max(DISCORD_LIMITS.COMPONENTS_V2_MAX_TEXTS_PER_SECTION),
  accessory: z
    .union([
      z.object({
        kind: z.literal('thumbnail'),
        url: z.string().max(DISCORD_LIMITS.MEDIA_MAX_URL),
        alt: z.string().max(DISCORD_LIMITS.IMAGE_MAX_ALT).optional(),
        spoiler: z.boolean().optional(),
      }),
      z.object({
        kind: z.literal('button'),
        button: ComponentsV2ButtonSchema,
      }),
    ])
    .optional(),
});

export const ComponentsV2MediaGallerySchema = z.object({
  type: z.literal('media_gallery'),
  items: z
    .array(
      z.object({
        url: z.string().max(DISCORD_LIMITS.MEDIA_MAX_URL),
        alt: z.string().max(DISCORD_LIMITS.IMAGE_MAX_ALT).optional(),
        spoiler: z.boolean().optional(),
      })
    )
    .min(1)
    .max(DISCORD_LIMITS.COMPONENTS_V2_MAX_GALLERY_ITEMS),
});

export const ComponentsV2SeparatorSchema = z.object({
  type: z.literal('separator'),
  divider: z.boolean(),
  spacing: z.enum(['small', 'large']),
});

export const ComponentsV2ButtonRowSchema = z.object({
  type: z.literal('button_row'),
  buttons: z.array(ComponentsV2ButtonSchema).min(1).max(DISCORD_LIMITS.COMPONENTS_V2_MAX_BUTTONS_PER_ROW),
});

const InnerBlockSchema = z.discriminatedUnion('type', [
  ComponentsV2TextDisplaySchema,
  ComponentsV2SectionSchema,
  ComponentsV2MediaGallerySchema,
  ComponentsV2SeparatorSchema,
  ComponentsV2ButtonRowSchema,
]);

export const ComponentsV2BlockSchema = z.discriminatedUnion('type', [
  ComponentsV2TextDisplaySchema,
  ComponentsV2SectionSchema,
  ComponentsV2MediaGallerySchema,
  ComponentsV2SeparatorSchema,
  ComponentsV2ButtonRowSchema,
  z.object({
    type: z.literal('container'),
    accentColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    spoiler: z.boolean().optional(),
    items: z.array(InnerBlockSchema),
  }),
]);

export const ComponentsV2MessageSchema = z.array(ComponentsV2BlockSchema);

export const MessagePayloadSchema = z.object({
  mode: z.enum(['text', 'embed', 'components_v2']).default('text'),
  content: z.string().max(2000).optional(),
  embed: EmbedPayloadSchema.optional(),
  componentsV2: ComponentsV2MessageSchema.optional(),
  allowMentions: z.boolean().default(false),
  stickerId: z.string().optional(),
  interactionButton: z
    .object({
      label: z.string().min(1).max(DISCORD_LIMITS.BUTTON_MAX_LABEL),
      emoji: z.string().optional(),
      style: z.enum(['blurple', 'grey', 'green', 'red']).default('blurple'),
    })
    .optional(),
});

export const GuildCoreSettingsSchema = z.object({
  prefix: z.string().min(1).max(10).default(NIGHTBOT_BRAND.DEFAULT_PREFIX),
  enablePrefixCommands: z.boolean().default(true),
  ignoredChannels: z.array(z.string()).default([]),
  ignoredRoles: z.array(z.string()).default([]),
  restrictToMods: z.boolean().default(false),
  restrictSayToMods: z.boolean().default(true),
  useDiscordReply: z.boolean().default(false),
  respondWithEmbeds: z.boolean().default(false),
  language: z.enum(['en', 'ar']).default('en'),
  botProfile: z
    .object({
      nickname: z.string().max(32).default(''),
      avatarUrl: z.string().max(2048).default(''),
      bannerUrl: z.string().max(2048).default(''),
      bio: z.string().max(190).default(''),
    })
    .default({ nickname: '', avatarUrl: '', bannerUrl: '', bio: '' }),
});

export const CustomCommandSchema = z.object({
  name: z
    .string()
    .min(1)
    .max(32)
    .regex(/^[\p{L}\p{M}\p{N}_-]+$/u),
  description: z.string().max(200).default(''),
  usages: z.array(z.string()).default([]),
  examples: z.array(z.string()).default([]),
  categoryId: z.string().nullable().default(null),
  enabled: z.boolean().default(true),
  response: MessagePayloadSchema,
  responseChannelId: z.string().nullable().default(null),
  deleteAfterSec: z.number().int().min(0).max(1200).nullable().default(null),
  requiredArgs: z.number().int().min(0).max(20).default(0),
  trigger: z.enum(['typed', 'slash', 'both']).default('typed'),
  allowMentions: z.boolean().default(false),
  deleteTrigger: z.boolean().default(false),
  suppressCommandOutput: z.boolean().default(false),
  permissions: z
    .object({
      requiredChannels: z.array(z.string()).default([]),
      requiredRoles: z.array(z.string()).default([]),
      ignoredChannels: z.array(z.string()).default([]),
      ignoredRoles: z.array(z.string()).default([]),
    })
    .default({ requiredChannels: [], requiredRoles: [], ignoredChannels: [], ignoredRoles: [] }),
  cooldown: z
    .object({
      seconds: z.number().int().min(0).max(86400).default(0),
      type: z.enum(['user', 'global']).default('user'),
      message: z.string().max(1000).default(''),
    })
    .default({ seconds: 0, type: 'user', message: '' }),
});

export const AutoReplyTriggerSchema = z.object({
  type: z.enum(AUTO_REPLY_TRIGGERS.map((t) => t.type)),
  value: z.string().max(500).default(''),
  wildcard: z.boolean().default(false),
});

export const AutoReplySchema = z.object({
  name: z.string().min(1).max(100),
  enabled: z.boolean().default(true),
  triggers: z.array(AutoReplyTriggerSchema).min(1).max(DISCORD_LIMITS.AUTO_REPLY_MAX_TRIGGERS),
  responseType: z.enum(['message', 'reaction']),
  reactions: z.array(z.string()).max(DISCORD_LIMITS.AUTO_REPLY_MAX_REACTIONS).default([]),
  message: MessagePayloadSchema.optional(),
  responseChannelId: z.string().nullable().default(null),
  deleteAfterSec: z.number().int().min(0).max(1200).nullable().default(null),
  useReply: z.boolean().default(false),
  deleteTrigger: z.boolean().default(false),
  allowMentions: z.boolean().default(false),
  permissions: z
    .object({
      requiredChannels: z.array(z.string()).default([]),
      requiredRoles: z.array(z.string()).default([]),
      ignoredChannels: z.array(z.string()).default([]),
      ignoredRoles: z.array(z.string()).default([]),
    })
    .default({ requiredChannels: [], requiredRoles: [], ignoredChannels: [], ignoredRoles: [] }),
});

/** Forms have one page unless the editor adds more. */
const FIRST_PAGE_ID = 'page_1';

export const FormQuestionSchema = z.object({
  id: z.string().min(1),
  pageId: z.string().min(1).default(FIRST_PAGE_ID),
  type: z.enum(FORM_QUESTION_TYPES.map((t) => t.type)),
  title: z.string().min(1).max(500),
  description: z.string().max(1000).optional(),
  required: z.boolean().default(false),
  minLength: z.number().int().min(0).max(DISCORD_LIMITS.FORM_MAX_ANSWER_LENGTH).optional(),
  maxLength: z.number().int().min(1).max(DISCORD_LIMITS.FORM_MAX_ANSWER_LENGTH).optional(),
  validation: z
    .object({
      rule: z.enum(FORM_VALIDATION_RULES.map((r) => r.rule)).default('none'),
      param: z.string().max(256).optional(),
      errorMessage: z.string().max(300).optional(),
    })
    .optional(),
  options: z.array(z.string().max(256)).max(DISCORD_LIMITS.FORM_MAX_CHOICES_PER_QUESTION).optional(),
  allowMultiple: z.boolean().optional(),
  scaleMin: z.number().int().min(0).max(10).optional(),
  scaleMax: z.number().int().min(1).max(10).optional(),
  scaleMinLabel: z.string().max(64).optional(),
  scaleMaxLabel: z.string().max(64).optional(),
  points: z.number().min(0).max(1000).optional(),
  correctAnswers: z.array(z.string()).optional(),
});

export const FormSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).default(''),
  headerImageUrl: urlString.optional(),
  isOpen: z.boolean().default(false),
  theme: z
    .object({
      backgroundColor: z.string().default('#05070B'),
      accentColor: z.string().default('#3B82F6'),
      fontStyle: z.enum(['sans', 'serif', 'mono']).default('sans'),
      bannerUrl: urlString.optional(),
      showProgressBar: z.boolean().default(true),
      shuffleQuestions: z.boolean().default(false),
    })
    .default({
      backgroundColor: '#05070B',
      accentColor: '#3B82F6',
      fontStyle: 'sans',
      showProgressBar: true,
      shuffleQuestions: false,
    }),
  responseSettings: z
    .object({
      serverMembersOnly: z.boolean().default(true),
      isApplication: z.boolean().default(true),
      isQuiz: z.boolean().default(false),
      passingPoints: z.number().min(0).default(0),
      autoReviewQuiz: z.boolean().default(false),
      showMissedQuestions: z.boolean().default(true),
      showCorrectAnswers: z.boolean().default(false),
      showPointValues: z.boolean().default(true),
      allowAnonymous: z.boolean().default(false),
      showSubmitAnother: z.boolean().default(false),
      onePerMember: z.boolean().default(false),
      cooldownDays: z.number().int().min(0).max(365).default(0),
      allowEditAfterSubmit: z.boolean().default(false),
      editLimit: z.number().int().min(0).max(100).default(0),
      minAccountAgeDays: z.number().int().min(0).max(3650).default(0),
      minMemberAgeDays: z.number().int().min(0).max(3650).default(0),
    })
    .default({
      serverMembersOnly: true,
      isApplication: true,
      isQuiz: false,
      passingPoints: 0,
      autoReviewQuiz: false,
      showMissedQuestions: true,
      showCorrectAnswers: false,
      showPointValues: true,
      allowAnonymous: false,
      showSubmitAnother: false,
      onePerMember: false,
      cooldownDays: 0,
      allowEditAfterSubmit: false,
      editLimit: 0,
      minAccountAgeDays: 0,
      minMemberAgeDays: 0,
    }),
  submissionSettings: z
    .object({
      channelId: z.string().nullable().default(null),
      alertRoles: z.array(z.string()).default([]),
      reviewerRoles: z.array(z.string()).default([]),
      managerRoles: z.array(z.string()).default([]),
      confirmationMessage: z.string().max(1000).default('Thank you! Your response has been recorded.'),
      closedMessage: z.string().max(1000).default('This form is currently closed.'),
    })
    .default({
      channelId: null,
      alertRoles: [],
      reviewerRoles: [],
      managerRoles: [],
      confirmationMessage: 'Thank you! Your response has been recorded.',
      closedMessage: 'This form is currently closed.',
    }),
  autoClose: z
    .object({
      enabled: z.boolean().default(false),
      closeAt: z.string().nullable().default(null),
      maxResponses: z.number().int().min(1).max(10000).nullable().default(null),
      notifyChannel: z.boolean().default(true),
    })
    .default({ enabled: false, closeAt: null, maxResponses: null, notifyChannel: true }),
  approvalActions: z
    .array(
      z.object({
        type: z.enum(['send_message', 'send_dm', 'add_roles', 'remove_roles']),
        channelId: z.string().optional(),
        message: z.string().max(2000).optional(),
        roleIds: z.array(z.string()).optional(),
      })
    )
    .default([]),
  rejectionActions: z
    .array(
      z.object({
        type: z.enum(['send_message', 'send_dm', 'add_roles', 'remove_roles']),
        channelId: z.string().optional(),
        message: z.string().max(2000).optional(),
        roleIds: z.array(z.string()).optional(),
      })
    )
    .default([]),
  pages: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().max(200).default(''),
        description: z.string().max(1000).default(''),
        headerImageUrl: urlString.optional(),
      })
    )
    .max(DISCORD_LIMITS.FORM_MAX_PAGES)
    .default([{ id: FIRST_PAGE_ID, title: '', description: '' }]),
  questions: z.array(FormQuestionSchema).max(DISCORD_LIMITS.FORM_MAX_QUESTIONS),
});
export type FormDefinition = z.infer<typeof FormSchema>;
export type FormQuestion = z.infer<typeof FormQuestionSchema>;

export const BanAppealConfigSchema = z.object({
  enabled: z.boolean().default(false),
  vanitySlug: z.string().max(64).optional(),
  logChannelId: z.string().optional(),
  turnaroundMode: z.enum(['manual', 'automatic']).default('manual'),
  turnaroundDays: z.number().int().min(1).max(365).default(3),
  alertRoles: z.array(z.string()).default([]),
  bannedReasonSnippets: z.array(z.string()).default([]),
  allowTempAppeals: z.boolean().default(false),
  minTempBanDays: z.number().int().min(0).max(365).default(0),
  allowMultipleAppeals: z.boolean().default(false),
  appealCooldownDays: z.number().int().min(0).max(365).default(7),
  appearance: z
    .object({
      bannerUrl: urlString.optional(),
      title: z.string().max(200).optional(),
      description: z.string().max(2000).optional(),
      submitLabel: z.string().max(80).optional(),
      accentColor: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
    })
    .default({}),
  questions: z
    .array(
      z.object({
        id: z.string().min(1),
        type: z.enum(APPEAL_QUESTION_TYPES.map((t) => t.type)),
        title: z.string().min(1).max(500),
        description: z.string().max(1000).optional(),
        required: z.boolean().optional(),
        minLength: z.number().int().min(0).max(2000).optional(),
        maxLength: z.number().int().min(1).max(2000).optional(),
        options: z.array(z.string()).max(25).optional(),
        allowMultiple: z.boolean().optional(),
        scaleMin: z.number().int().min(0).max(10).optional(),
        scaleMax: z.number().int().min(1).max(10).optional(),
        scaleMinLabel: z.string().max(64).optional(),
        scaleMaxLabel: z.string().max(64).optional(),
      })
    )
    .max(50)
    .default([]),
});

export const AutoPurgeSchema = z
  .array(
    z.strictObject({
      id: z.string().regex(/^[\w-]{1,40}$/),
      channelId: z
        .string()
        .regex(/^\d{17,21}$/)
        .nullable()
        .optional(),
      everyHours: z.number().int().min(1).max(168),
    })
  )
  .max(10);
