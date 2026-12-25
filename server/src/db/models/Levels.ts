import mongoose, { Schema } from 'mongoose';

export interface MemberLevelDoc {
  guildId: string;
  userId: string;
  xp: number;
  /** Name and picture for the web leaderboard, from the last time the member earned XP. */
  name: string;
  avatarUrl: string;
  /** XP is kept when a member leaves, but leaderboards only show members who are here. */
  inServer: boolean;
}

const memberLevelSchema = new Schema<MemberLevelDoc>(
  {
    guildId: { type: String, required: true },
    userId: { type: String, required: true },
    xp: { type: Number, default: 0 },
    name: { type: String, default: '' },
    avatarUrl: { type: String, default: '' },
    inServer: { type: Boolean, default: true },
  },
  { versionKey: false, collection: 'member_levels' }
);
memberLevelSchema.index({ guildId: 1, userId: 1 }, { unique: true });
memberLevelSchema.index({ guildId: 1, inServer: 1, xp: -1 });
export const MemberLevelModel =
  (mongoose.models.MemberLevel as mongoose.Model<MemberLevelDoc>) ||
  mongoose.model<MemberLevelDoc>('MemberLevel', memberLevelSchema);

export interface CardBackgroundDoc {
  _id: mongoose.Types.ObjectId;
  guildId: string;
  /** A JPEG in exactly the size of a card. */
  data: Buffer;
  createdAt: Date;
}

const cardBackgroundSchema = new Schema<CardBackgroundDoc>(
  { guildId: { type: String, required: true, index: true }, data: { type: Buffer, required: true } },
  { versionKey: false, timestamps: { createdAt: true, updatedAt: false }, collection: 'card_backgrounds' }
);
export const CardBackgroundModel =
  (mongoose.models.CardBackground as mongoose.Model<CardBackgroundDoc>) ||
  mongoose.model<CardBackgroundDoc>('CardBackground', cardBackgroundSchema);
