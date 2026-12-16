import mongoose, { Schema } from 'mongoose';

const formSchema = new Schema(
  {
    guildId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    headerImageUrl: { type: String, default: '' },
    isOpen: { type: Boolean, default: false },
    theme: { type: Schema.Types.Mixed, default: () => ({}) },
    responseSettings: { type: Schema.Types.Mixed, default: () => ({}) },
    submissionSettings: { type: Schema.Types.Mixed, default: () => ({}) },
    autoClose: { type: Schema.Types.Mixed, default: () => ({ enabled: false }) },
    approvalActions: { type: [Schema.Types.Mixed], default: [] },
    rejectionActions: { type: [Schema.Types.Mixed], default: [] },
    pages: { type: [Schema.Types.Mixed], default: [] },
    questions: { type: [Schema.Types.Mixed], default: [] },
    responseCount: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'forms' }
);
export const FormModel = mongoose.models.Form || mongoose.model('Form', formSchema);

const formResponseSchema = new Schema(
  {
    formId: { type: String, required: true, index: true },
    guildId: { type: String, required: true, index: true },
    respondentId: { type: String, required: true },
    respondentTag: { type: String, default: '' },
    answers: { type: Schema.Types.Mixed, required: true },
    pastedFields: { type: [String], default: [] },
    quizScore: { type: Number, default: null },
    maxScore: { type: Number, default: null },
    quizPassed: { type: Boolean, default: null },
    isTest: { type: Boolean, default: false },
    dmConsent: { type: Boolean, default: false },
    editCount: { type: Number, default: 0 },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'recorded'], default: 'pending' },
    reviewerId: { type: String, default: null },
    reviewerTag: { type: String, default: null },
    reviewComment: { type: String, default: '' },
    reviewedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'form_responses' }
);
formResponseSchema.index({ formId: 1, respondentId: 1, createdAt: -1 });
export const FormResponseModel =
  mongoose.models.FormResponse || mongoose.model('FormResponse', formResponseSchema);

const banAppealSchema = new Schema(
  {
    guildId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    userTag: { type: String, default: '' },
    banReasonSnapshot: { type: String, default: '' },
    answers: { type: Schema.Types.Mixed, required: true },
    dmOnReview: { type: Boolean, default: true },
    autoRejoin: { type: Boolean, default: false },
    status: { type: String, enum: ['pending', 'accepted', 'denied'], default: 'pending', index: true },
    reviewedBy: { type: String, default: null },
    reviewerTag: { type: String, default: null },
    reviewComment: { type: String, default: '' },
    logMessageId: { type: String, default: null },
    reviewedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'ban_appeals' }
);
banAppealSchema.index({ guildId: 1, status: 1, createdAt: -1 });
export const BanAppealModel =
  mongoose.models.BanAppeal || mongoose.model('BanAppeal', banAppealSchema);

const suggestionSchema = new Schema(
  {
    guildId: { type: String, required: true, index: true },
    suggestionNumber: { type: Number, required: true },
    authorId: { type: String, required: true },
    authorTag: { type: String, default: '' },
    channelId: { type: String, required: true },
    threadId: { type: String, default: null },
    messageId: { type: String, required: true, index: true },
    submissionStyle: { type: String, enum: ['slash', 'modal'], default: 'slash' },
    text: { type: String, required: true },
    commandArgs: { type: [Schema.Types.Mixed], default: [] },
    formFields: { type: [Schema.Types.Mixed], default: [] },
    status: { type: String, default: 'Pending' },
    columnId: { type: String, default: null },
    order: { type: Number, default: 0 },
    upvoters: { type: [String], default: [] },
    downvoters: { type: [String], default: [] },
    lastActionName: { type: String, default: null },
    reviewedBy: { type: String, default: null },
    reviewReason: { type: String, default: '' },
  },
  { timestamps: true, collection: 'suggestions' }
);
suggestionSchema.index({ guildId: 1, suggestionNumber: 1 }, { unique: true });
export const SuggestionModel =
  mongoose.models.Suggestion || mongoose.model('Suggestion', suggestionSchema);

const suggestionColumnSchema = new Schema(
  {
    guildId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    order: { type: Number, default: 0 },
    autoMoveActionId: { type: String, default: null },
  },
  { timestamps: true, collection: 'suggestion_columns' }
);
export const SuggestionColumnModel =
  mongoose.models.SuggestionColumn || mongoose.model('SuggestionColumn', suggestionColumnSchema);

const reportSchema = new Schema(
  {
    guildId: { type: String, required: true, index: true },
    targetType: { type: String, enum: ['message', 'user'], required: true },
    targetId: { type: String, required: true },
    channelId: { type: String, default: null },
    messageId: { type: String, default: null, index: true },
    messageExcerpt: { type: String, default: '' },
    reporters: {
      type: [
        {
          userId: String,
          reason: String,
          anonymous: Boolean,
          createdAt: Date,
        },
      ],
      default: [],
    },
    status: { type: String, enum: ['queued', 'forwarded', 'resolved', 'discarded'], default: 'queued' },
    queueMessageId: { type: String, default: null },
    autoDeleted: { type: Boolean, default: false },
    resolvedBy: { type: String, default: null },
  },
  { timestamps: true, collection: 'reports' }
);
export const ReportModel = mongoose.models.Report || mongoose.model('Report', reportSchema);

const starboardPostSchema = new Schema(
  {
    guildId: { type: String, required: true, index: true },
    sourceChannelId: { type: String, required: true },
    sourceMessageId: { type: String, required: true },
    starboardMessageId: { type: String, required: true },
    authorId: { type: String, required: true },
    starCount: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'starboard_posts' }
);
starboardPostSchema.index({ guildId: 1, sourceMessageId: 1 }, { unique: true });
export const StarboardPostModel =
  mongoose.models.StarboardPost || mongoose.model('StarboardPost', starboardPostSchema);

const robloxLinkSchema = new Schema(
  {
    discordUserId: { type: String, required: true, unique: true },
    robloxUserId: { type: Number, required: true, index: true },
    robloxUsername: { type: String, required: true },
    robloxCreatedAtMs: { type: Number, default: null },
    verifiedAt: { type: Date, default: () => new Date() },
  },
  { timestamps: true, collection: 'roblox_links' }
);
export const RobloxLinkModel =
  mongoose.models.RobloxLink || mongoose.model('RobloxLink', robloxLinkSchema);

const robloxExclusionSchema = new Schema(
  {
    guildId: { type: String, required: true, index: true },
    robloxUserId: { type: Number, required: true },
    robloxUsername: { type: String, required: true },
    avatarUrl: { type: String, default: '' },
    reason: { type: String, default: '' },
  },
  { timestamps: true, collection: 'roblox_exclusions' }
);
robloxExclusionSchema.index({ guildId: 1, robloxUserId: 1 }, { unique: true });
export const RobloxExclusionModel =
  mongoose.models.RobloxExclusion || mongoose.model('RobloxExclusion', robloxExclusionSchema);
