import type { NightNewsIssueInput } from '@nightbot/shared';
import mongoose, { Schema } from 'mongoose';

/** A member who agreed to get NightNews in their DMs. Only `nightNewsSubscribers.ts` creates these. */
export interface SubscriberDoc {
  guildId: string;
  userId: string;
  via: 'button' | 'command' | 'reaction_roles';
  since: Date;
  /** Their DM channel with the bot. Discord limits opening DMs, so it is opened once and reused. */
  dmChannelId: string | null;
}

const subscriberSchema = new Schema<SubscriberDoc>(
  {
    guildId: { type: String, required: true },
    userId: { type: String, required: true },
    via: { type: String, required: true },
    since: { type: Date, required: true },
    dmChannelId: { type: String, default: null },
  },
  { versionKey: false, collection: 'nightnews_subscribers' }
);
subscriberSchema.index({ guildId: 1, userId: 1 }, { unique: true });
export const SubscriberModel =
  (mongoose.models.NightNewsSubscriber as mongoose.Model<SubscriberDoc>) ||
  mongoose.model<SubscriberDoc>('NightNewsSubscriber', subscriberSchema);

export type IssueStatus = 'draft' | 'scheduled' | 'preparing' | 'sending' | 'paused' | 'done' | 'cancelled';
export type DeliveryState =
  | 'waiting'
  /** Being sent right now. */
  | 'claimed'
  | 'sent'
  /** The member does not accept DMs from this server. */
  | 'closed'
  | 'left'
  /** They unsubscribed, or their roles no longer fit. */
  | 'skipped'
  | 'failed'
  /** It may have arrived: the bot stopped, or Discord did not answer. Never sent again. */
  | 'unknown'
  | 'cancelled';

export interface IssueDoc extends NightNewsIssueInput {
  _id: unknown;
  guildId: string;
  number: number;
  /** Goes up with every edit, so nobody confirms a message that was changed meanwhile. */
  version: number;
  status: IssueStatus;
  /** The repeating Issue this one was made from. */
  parentId: string | null;
  createdById: string;
  createdByName: string;
  sentByName: string | null;
  createdAt: Date;
  sendAt: Date | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  pausedReason: 'staff' | 'plugin_off' | 'flagged' | 'rejected' | null;
  post: 'waiting' | 'claimed' | 'done' | 'failed';
  postMessageId: string | null;
  total: number;
  /** Written when the Issue is over, and kept after the rows are deleted. */
  results: Partial<Record<DeliveryState, number>> | null;
}

const issueSchema = new Schema<IssueDoc>(
  {
    guildId: { type: String, required: true },
    number: { type: Number, required: true },
    name: { type: String, required: true },
    message: { type: Schema.Types.Mixed, required: true },
    audience: { type: Schema.Types.Mixed, required: true },
    channelPost: { type: Schema.Types.Mixed, required: true },
    schedule: { type: Schema.Types.Mixed, required: true },
    version: { type: Number, default: 1 },
    status: { type: String, default: 'draft' },
    parentId: { type: String, default: null },
    createdById: { type: String, required: true },
    createdByName: { type: String, required: true },
    sentByName: { type: String, default: null },
    createdAt: { type: Date, required: true },
    sendAt: { type: Date, default: null },
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
    pausedReason: { type: String, default: null },
    post: { type: String, default: 'waiting' },
    postMessageId: { type: String, default: null },
    total: { type: Number, default: 0 },
    results: { type: Schema.Types.Mixed, default: null },
  },
  { versionKey: false, minimize: false, collection: 'nightnews_issues' }
);
issueSchema.index({ guildId: 1, number: -1 }, { unique: true });
issueSchema.index({ status: 1, sendAt: 1 });
export const IssueModel =
  (mongoose.models.NightNewsIssue as mongoose.Model<IssueDoc>) ||
  mongoose.model<IssueDoc>('NightNewsIssue', issueSchema);

export interface DeliveryDoc {
  _id: unknown;
  issueId: string;
  guildId: string;
  userId: string;
  state: DeliveryState;
  at: Date | null;
  /** Set when the Issue is over. */
  deleteAt: Date | null;
}

const deliverySchema = new Schema<DeliveryDoc>(
  {
    issueId: { type: String, required: true },
    guildId: { type: String, required: true },
    userId: { type: String, required: true },
    state: { type: String, default: 'waiting' },
    at: { type: Date, default: null },
    deleteAt: { type: Date, default: null },
  },
  { versionKey: false, collection: 'nightnews_deliveries' }
);
deliverySchema.index({ issueId: 1, userId: 1 }, { unique: true });
deliverySchema.index({ issueId: 1, state: 1 });
deliverySchema.index({ guildId: 1, userId: 1 });
deliverySchema.index({ deleteAt: 1 }, { expireAfterSeconds: 0 });
export const DeliveryModel =
  (mongoose.models.NightNewsDelivery as mongoose.Model<DeliveryDoc>) ||
  mongoose.model<DeliveryDoc>('NightNewsDelivery', deliverySchema);
