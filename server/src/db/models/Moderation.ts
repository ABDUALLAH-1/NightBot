import mongoose, { Schema } from 'mongoose';
import { DISCORD_LIMITS } from '@nightbot/shared';

export type ModActionType =
  'warn' | 'mute' | 'unmute' | 'kick' | 'softban' | 'ban' | 'unban' | 'lock' | 'unlock' | 'quarantine' | 'unquarantine';

export interface ModCaseDoc {
  guildId: string;
  caseNumber: number;
  action: ModActionType;
  targetId: string;
  moderatorId: string;
  reason: string;
  durationMs: number | null;
  expiresAt: Date | null;
  active: boolean;
  voided: boolean;
  voidedBy?: string;
  voidedAt?: Date;
  automatic: boolean;
  points: number;
  modlogChannelId?: string;
  modlogMessageId?: string;
  savedRoles: string[];
  createdAt: Date;
}

const modCaseSchema = new Schema<ModCaseDoc>(
  {
    guildId: { type: String, required: true, index: true },
    caseNumber: { type: Number, required: true },
    action: { type: String, required: true },
    targetId: { type: String, required: true, index: true },
    moderatorId: { type: String, required: true, index: true },
    reason: { type: String, default: 'No reason provided' },
    durationMs: { type: Number, default: null },
    expiresAt: { type: Date, default: null },
    active: { type: Boolean, default: true },
    voided: { type: Boolean, default: false },
    voidedBy: { type: String },
    voidedAt: { type: Date },
    automatic: { type: Boolean, default: false },
    points: { type: Number, default: 0 },
    modlogChannelId: { type: String },
    modlogMessageId: { type: String },
    savedRoles: { type: [String], default: [] },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'mod_cases' }
);
modCaseSchema.index({ guildId: 1, caseNumber: 1 }, { unique: true });
modCaseSchema.index({ guildId: 1, targetId: 1, createdAt: -1 });
export const ModCaseModel = mongoose.models.ModCase || mongoose.model<ModCaseDoc>('ModCase', modCaseSchema);

export interface MemberNoteDoc {
  guildId: string;
  targetId: string;
  noteId: string;
  authorId: string;
  content: string;
  history: Array<{ content: string; editedBy: string; editedAt: Date }>;
  createdAt: Date;
}

const memberNoteSchema = new Schema<MemberNoteDoc>(
  {
    guildId: { type: String, required: true, index: true },
    targetId: { type: String, required: true, index: true },
    noteId: { type: String, required: true },
    authorId: { type: String, required: true },
    content: { type: String, required: true },
    history: {
      type: [
        {
          content: String,
          editedBy: String,
          editedAt: Date,
        },
      ],
      default: [],
    },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'member_notes' }
);
memberNoteSchema.index({ guildId: 1, targetId: 1, noteId: 1 }, { unique: true });
export const MemberNoteModel =
  mongoose.models.MemberNote || mongoose.model<MemberNoteDoc>('MemberNote', memberNoteSchema);

export interface AutomodInfractionDoc {
  guildId: string;
  userId: string;
  filterKey: string;
  createdAt: Date;
}

const automodInfractionSchema = new Schema<AutomodInfractionDoc>(
  {
    guildId: { type: String, required: true },
    userId: { type: String, required: true },
    filterKey: { type: String, required: true },
    createdAt: { type: Date, default: () => new Date() },
  },
  { collection: 'automod_infractions' }
);
automodInfractionSchema.index({ guildId: 1, userId: 1 });
automodInfractionSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: DISCORD_LIMITS.AUTOMOD_INFRACTION_WINDOW_SECONDS }
);
export const AutomodInfractionModel =
  mongoose.models.AutomodInfraction ||
  mongoose.model<AutomodInfractionDoc>('AutomodInfraction', automodInfractionSchema);
