import mongoose, { Schema } from 'mongoose';

const customCommandSchema = new Schema(
  {
    guildId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    usages: { type: [String], default: [] },
    examples: { type: [String], default: [] },
    categoryId: { type: String, default: null },
    enabled: { type: Boolean, default: true },
    response: { type: Schema.Types.Mixed, required: true },
    responseChannelId: { type: String, default: null },
    deleteAfterSec: { type: Number, default: null },
    requiredArgs: { type: Number, default: 0 },
    trigger: { type: String, default: 'typed' },
    allowMentions: { type: Boolean, default: false },
    deleteTrigger: { type: Boolean, default: false },
    suppressCommandOutput: { type: Boolean, default: false },
    permissions: { type: Schema.Types.Mixed, default: () => ({}) },
    cooldown: { type: Schema.Types.Mixed, default: () => ({ seconds: 0, type: 'user', message: '' }) },
  },
  { timestamps: true, collection: 'custom_commands' }
);
customCommandSchema.index({ guildId: 1, name: 1 }, { unique: true });
export const CustomCommandModel = mongoose.models.CustomCommand || mongoose.model('CustomCommand', customCommandSchema);

const commandCategorySchema = new Schema(
  {
    guildId: { type: String, required: true, index: true },
    name: { type: String, required: true },
  },
  { timestamps: true, collection: 'command_categories' }
);
commandCategorySchema.index({ guildId: 1, name: 1 }, { unique: true });
export const CommandCategoryModel =
  mongoose.models.CommandCategory || mongoose.model('CommandCategory', commandCategorySchema);

const commandExportSchema = new Schema(
  {
    code: { type: String, required: true, unique: true },
    sourceCommandId: { type: String },
    payload: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true, collection: 'command_exports' }
);
export const CommandExportModel = mongoose.models.CommandExport || mongoose.model('CommandExport', commandExportSchema);

const autoReplySchema = new Schema(
  {
    guildId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    enabled: { type: Boolean, default: true },
    triggers: { type: [Schema.Types.Mixed], default: [] },
    responseType: { type: String, enum: ['message', 'reaction'], default: 'message' },
    reactions: { type: [String], default: [] },
    message: { type: Schema.Types.Mixed },
    responseChannelId: { type: String, default: null },
    deleteAfterSec: { type: Number, default: null },
    useReply: { type: Boolean, default: false },
    deleteTrigger: { type: Boolean, default: false },
    allowMentions: { type: Boolean, default: false },
    permissions: { type: Schema.Types.Mixed, default: () => ({}) },
  },
  { timestamps: true, collection: 'auto_replies' }
);
export const AutoReplyModel = mongoose.models.AutoReply || mongoose.model('AutoReply', autoReplySchema);

const reactionRolePanelSchema = new Schema(
  {
    guildId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    creationType: { type: String, enum: ['buttons', 'reactions', 'dropdown', 'custom_message'], default: 'buttons' },
    maxOne: { type: Boolean, default: false },
    channelId: { type: String, required: true },
    messageId: { type: String, default: null },
    message: { type: Schema.Types.Mixed, required: true },
    globalAllowedRoles: { type: [String], default: [] },
    globalIgnoredRoles: { type: [String], default: [] },
    dmOnToggle: { type: Boolean, default: false },
    roles: { type: [Schema.Types.Mixed], default: [] },
    /** Roles the published message says send NightNews DMs. Set when it is published. */
    nightNewsRoles: { type: [String], default: [] },
  },
  { timestamps: true, collection: 'reaction_role_panels' }
);
reactionRolePanelSchema.index({ guildId: 1, messageId: 1 });
export const ReactionRolePanelModel =
  mongoose.models.ReactionRolePanel || mongoose.model('ReactionRolePanel', reactionRolePanelSchema);

const savedMessageSchema = new Schema(
  {
    guildId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    channelId: { type: String, required: true },
    publishedChannelId: { type: String, default: null },
    publishedMessageId: { type: String, default: null },
    hasUnpublishedChanges: { type: Boolean, default: true },
    allowMentions: { type: Boolean, default: false },
    payload: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true, collection: 'saved_messages' }
);
savedMessageSchema.index({ guildId: 1, name: 1 }, { unique: true });
export const SavedMessageModel = mongoose.models.SavedMessage || mongoose.model('SavedMessage', savedMessageSchema);

const recurringReminderSchema = new Schema(
  {
    guildId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    channelId: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, required: true },
    intervalValue: { type: Number, required: true, min: 1 },
    intervalUnit: { type: String, enum: ['minutes', 'hours', 'days', 'weeks', 'months'], default: 'hours' },
    daysOfWeek: { type: [Number], default: [0, 1, 2, 3, 4, 5, 6] },
    firstPostAt: { type: Date, default: null },
    nextRunAt: { type: Date, required: true, index: true },
    autoDeleteMode: {
      type: String,
      enum: ['none', 'sticky_if_not_bottom', 'always_delete_resend'],
      default: 'none',
    },
    lastMessageId: { type: String, default: null },
    enabled: { type: Boolean, default: true },
    pausedUntil: { type: Date, default: null },
  },
  { timestamps: true, collection: 'recurring_reminders' }
);
export const RecurringReminderModel =
  mongoose.models.RecurringReminder || mongoose.model('RecurringReminder', recurringReminderSchema);
