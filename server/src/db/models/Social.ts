import mongoose, { Schema } from 'mongoose';

/** What was already announced for one followed account in one server. */
export interface SocialStateDoc {
  guildId: string;
  /** The id of the entry in the settings, joined with the account, so a changed account starts fresh. */
  key: string;
  /** YouTube: videos that were already seen. */
  seen: string[];
  /** Twitch and Kick: the stream that was announced last. */
  streamId: string | null;
  live: boolean;
  startedAt: Date | null;
  /** The last check that found the stream running. */
  seenAt: Date | null;
  endedAt: Date | null;
  /** Checks in a row that found the stream offline. */
  misses: number;
  title: string;
  category: string;
  channelId: string | null;
  messageId: string | null;
}

const socialStateSchema = new Schema<SocialStateDoc>(
  {
    guildId: { type: String, required: true },
    key: { type: String, required: true },
    seen: { type: [String], default: [] },
    streamId: { type: String, default: null },
    live: { type: Boolean, default: false },
    startedAt: { type: Date, default: null },
    seenAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    misses: { type: Number, default: 0 },
    title: { type: String, default: '' },
    category: { type: String, default: '' },
    channelId: { type: String, default: null },
    messageId: { type: String, default: null },
  },
  { versionKey: false, collection: 'social_states' }
);
socialStateSchema.index({ guildId: 1, key: 1 }, { unique: true });
export const SocialStateModel =
  (mongoose.models.SocialState as mongoose.Model<SocialStateDoc>) ||
  mongoose.model<SocialStateDoc>('SocialState', socialStateSchema);
