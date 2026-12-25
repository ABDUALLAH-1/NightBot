import mongoose, { Schema } from 'mongoose';
import { DISCORD_LIMITS } from '@nightbot/shared';

const scheduledTaskSchema = new Schema(
  {
    kind: {
      type: String,
      enum: [
        'temp_ban_expire',
        'temp_mute_expire',
        'temp_lock_expire',
        'personal_reminder',
        'guild_data_delete',
        'quarantine_renew',
        'verification_kick',
      ],
      required: true,
    },
    guildId: { type: String, default: null, index: true },
    targetId: { type: String, required: true },
    channelId: { type: String, default: null },
    caseNumber: { type: Number, default: null },
    payload: { type: Schema.Types.Mixed, default: () => ({}) },
    executeAt: { type: Date, required: true, index: true },
    status: { type: String, enum: ['pending', 'done', 'failed_perms', 'cancelled'], default: 'pending', index: true },
    attempts: { type: Number, default: 0 },
    lastError: { type: String, default: null },
  },
  { timestamps: true, collection: 'scheduled_tasks' }
);
export const ScheduledTaskModel = mongoose.models.ScheduledTask || mongoose.model('ScheduledTask', scheduledTaskSchema);

const usageLogSchema = new Schema(
  {
    guildId: { type: String, required: true, index: true },
    kind: { type: String, enum: ['dashboard', 'command'], required: true },
    actorId: { type: String, required: true },
    actorTag: { type: String, required: true },
    summary: { type: String, required: true },
    dangerous: { type: Boolean, default: false },
    createdAt: { type: Date, default: () => new Date() },
  },
  { collection: 'usage_logs' }
);
usageLogSchema.index({ guildId: 1, kind: 1, createdAt: -1 });
export const UsageLogModel = mongoose.models.UsageLog || mongoose.model('UsageLog', usageLogSchema);

const messageCacheSchema = new Schema(
  {
    _id: { type: String, required: true },
    guildId: { type: String, required: true, index: true },
    channelId: { type: String, required: true },
    authorId: { type: String, required: true },
    authorTag: { type: String, default: '' },
    authorBot: { type: Boolean, default: false },
    content: { type: String, default: '' },
    attachmentUrls: { type: [String], default: [] },
    stickers: { type: [Schema.Types.Mixed], default: [] },
    embedsCount: { type: Number, default: 0 },
    pollData: { type: Schema.Types.Mixed, default: null },
    referencedMessageId: { type: String, default: null },
    createdAt: { type: Date, default: () => new Date() },
  },
  { collection: 'message_cache' }
);
messageCacheSchema.index({ createdAt: 1 }, { expireAfterSeconds: DISCORD_LIMITS.MESSAGE_CACHE_TTL_SECONDS });
export const MessageCacheModel = mongoose.models.MessageCache || mongoose.model('MessageCache', messageCacheSchema);

const userSessionSchema = new Schema(
  {
    _id: { type: String, required: true },
    userId: { type: String, required: true, index: true },
    username: { type: String, required: true },
    globalName: { type: String, default: '' },
    avatar: { type: String, default: null },
    accessToken: { type: String, required: true },
    refreshToken: { type: String, default: '' },
    scopes: { type: [String], default: [] },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, collection: 'user_sessions' }
);
userSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const UserSessionModel = mongoose.models.UserSession || mongoose.model('UserSession', userSessionSchema);

const userPreferenceSchema = new Schema(
  {
    _id: { type: String, required: true },
    pinnedGuildIds: { type: [String], default: [] },
    lastGuildId: { type: String, default: null },
    showQuickReturn: { type: Boolean, default: true },
    language: { type: String, enum: ['en', 'ar'], default: 'en' },
    theme: { type: String, enum: ['dark', 'light'], default: 'dark' },
  },
  { timestamps: true, collection: 'user_preferences' }
);
export const UserPreferenceModel =
  mongoose.models.UserPreference || mongoose.model('UserPreference', userPreferenceSchema);
