import mongoose, { Schema } from 'mongoose';

export interface SavedAccess {
  id: string;
  /** Discord's own numbers: 0 is a role, 1 is a member. */
  type: number;
  allow: string;
  deny: string;
}

/** A Temporary Channel that exists now. The record goes when the channel goes. */
export interface TempVoiceDoc {
  _id: mongoose.Types.ObjectId;
  guildId: string;
  channelId: string;
  ownerId: string;
  /** The permissions of the Creator Channel when this one was made. Every change starts from them. */
  base: SavedAccess[];
  locked: boolean;
  hidden: boolean;
  /** Let in by the owner, also while it is locked or hidden. */
  allowedIds: string[];
  /** Kicked by the owner. */
  bannedIds: string[];
  /** The message with the buttons. */
  panelId: string | null;
  createdAt: Date;
}

const tempVoiceSchema = new Schema<TempVoiceDoc>(
  {
    guildId: { type: String, required: true, index: true },
    channelId: { type: String, required: true, unique: true },
    ownerId: { type: String, required: true },
    base: { type: [Schema.Types.Mixed], default: [] } as never,
    locked: { type: Boolean, default: false },
    hidden: { type: Boolean, default: false },
    allowedIds: { type: [String], default: [] },
    bannedIds: { type: [String], default: [] },
    panelId: { type: String, default: null },
  },
  { versionKey: false, timestamps: { createdAt: true, updatedAt: false }, collection: 'temp_voice' }
);
export const TempVoiceModel =
  (mongoose.models.TempVoice as mongoose.Model<TempVoiceDoc>) ||
  mongoose.model<TempVoiceDoc>('TempVoice', tempVoiceSchema);
