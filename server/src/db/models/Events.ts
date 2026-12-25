import type { GiveawayInput } from '@nightbot/shared';
import mongoose, { Schema } from 'mongoose';

export interface GiveawayDoc extends Pick<
  GiveawayInput,
  'channelId' | 'prize' | 'description' | 'winnerCount' | 'requirements' | 'bonusEntries'
> {
  _id: mongoose.Types.ObjectId;
  guildId: string;
  number: number;
  messageId: string | null;
  hostId: string;
  endsAt: Date;
  status: 'running' | 'ended' | 'cancelled';
  /** Set while winners are drawn, so two draws never run at once. */
  drawingAt: Date | null;
  endedAt: Date | null;
  winnerIds: string[];
  /** Winners who were replaced. They cannot win again. */
  replacedIds: string[];
  entryCount: number;
  createdAt: Date;
}

const giveawaySchema = new Schema<GiveawayDoc>(
  {
    guildId: { type: String, required: true },
    number: { type: Number, required: true },
    channelId: { type: String, required: true },
    messageId: { type: String, default: null },
    prize: { type: String, required: true },
    description: { type: String, default: '' },
    winnerCount: { type: Number, required: true },
    hostId: { type: String, required: true },
    endsAt: { type: Date, required: true },
    requirements: { type: Schema.Types.Mixed, required: true },
    bonusEntries: { type: [Schema.Types.Mixed], default: [] } as never,
    status: { type: String, enum: ['running', 'ended', 'cancelled'], default: 'running' },
    drawingAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    winnerIds: { type: [String], default: [] },
    replacedIds: { type: [String], default: [] },
    entryCount: { type: Number, default: 0 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'giveaways' }
);
giveawaySchema.index({ guildId: 1, number: 1 }, { unique: true });
giveawaySchema.index({ status: 1, endsAt: 1 });
export const GiveawayModel =
  (mongoose.models.Giveaway as mongoose.Model<GiveawayDoc>) || mongoose.model<GiveawayDoc>('Giveaway', giveawaySchema);

export interface GiveawayEntryDoc {
  guildId: string;
  giveawayId: mongoose.Types.ObjectId;
  userId: string;
  /** How many chances: one, plus the bonus of the roles the member had when entering. */
  chances: number;
  /** Set when the giveaway ends. Entries are kept a while for rerolls, then deleted by the database. */
  deleteAt?: Date;
}

const giveawayEntrySchema = new Schema<GiveawayEntryDoc>(
  {
    guildId: { type: String, required: true },
    giveawayId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: String, required: true },
    chances: { type: Number, default: 1 },
    deleteAt: { type: Date },
  },
  { versionKey: false, collection: 'giveaway_entries' }
);
giveawayEntrySchema.index({ giveawayId: 1, userId: 1 }, { unique: true });
giveawayEntrySchema.index({ deleteAt: 1 }, { expireAfterSeconds: 0 });
export const GiveawayEntryModel =
  (mongoose.models.GiveawayEntry as mongoose.Model<GiveawayEntryDoc>) ||
  mongoose.model<GiveawayEntryDoc>('GiveawayEntry', giveawayEntrySchema);

/** What a member chose to share in one server. The year is never asked for. */
export interface BirthdayDoc {
  guildId: string;
  userId: string;
  day: number;
  month: number;
  celebratedAt: Date | null;
  /** The birthday role the member has now, and until when. */
  roleId: string | null;
  roleUntil: Date | null;
}

const birthdaySchema = new Schema<BirthdayDoc>(
  {
    guildId: { type: String, required: true },
    userId: { type: String, required: true },
    day: { type: Number, required: true },
    month: { type: Number, required: true },
    celebratedAt: { type: Date, default: null },
    roleId: { type: String, default: null },
    roleUntil: { type: Date, default: null },
  },
  { versionKey: false, collection: 'birthdays' }
);
birthdaySchema.index({ guildId: 1, userId: 1 }, { unique: true });
birthdaySchema.index({ guildId: 1, month: 1, day: 1 });
birthdaySchema.index({ roleUntil: 1 });
export const BirthdayModel =
  (mongoose.models.Birthday as mongoose.Model<BirthdayDoc>) || mongoose.model<BirthdayDoc>('Birthday', birthdaySchema);

/** Which invite a member joined with. One record per member, so joining twice never counts twice. */
export interface InviteJoinDoc {
  guildId: string;
  userId: string;
  /** Null when it is not known, for example for the server's own address. */
  inviterId: string | null;
  code: string | null;
  /** `waiting`: has not passed Join Verification yet. Only `counted` is an Invite Credit. */
  status: 'waiting' | 'counted' | 'fake' | 'left';
  joinedAt: Date;
}

const inviteJoinSchema = new Schema<InviteJoinDoc>(
  {
    guildId: { type: String, required: true },
    userId: { type: String, required: true },
    inviterId: { type: String, default: null },
    code: { type: String, default: null },
    status: { type: String, enum: ['waiting', 'counted', 'fake', 'left'], required: true },
    joinedAt: { type: Date, required: true },
  },
  { versionKey: false, collection: 'invite_joins' }
);
inviteJoinSchema.index({ guildId: 1, userId: 1 }, { unique: true });
inviteJoinSchema.index({ guildId: 1, inviterId: 1, status: 1 });
export const InviteJoinModel =
  (mongoose.models.InviteJoin as mongoose.Model<InviteJoinDoc>) ||
  mongoose.model<InviteJoinDoc>('InviteJoin', inviteJoinSchema);
