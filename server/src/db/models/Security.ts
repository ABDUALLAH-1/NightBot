import mongoose, { Schema } from 'mongoose';

export interface QuarantineDoc {
  guildId: string;
  userId: string;
  /** Given back on release. */
  roleIds: string[];
  reason: string;
  moderatorId: string;
  source: 'staff' | 'antinuke';
  active: boolean;
  releasedBy?: string;
  releasedAt?: Date;
  createdAt: Date;
}

const quarantineSchema = new Schema<QuarantineDoc>(
  {
    guildId: { type: String, required: true },
    userId: { type: String, required: true },
    roleIds: { type: [String], default: [] },
    reason: { type: String, default: '' },
    moderatorId: { type: String, required: true },
    source: { type: String, enum: ['staff', 'antinuke'], required: true },
    active: { type: Boolean, default: true },
    releasedBy: { type: String },
    releasedAt: { type: Date },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'quarantines' }
);
// One running quarantine per member, however many alarms go off at once.
quarantineSchema.index({ guildId: 1, userId: 1 }, { unique: true, partialFilterExpression: { active: true } });
export const QuarantineModel =
  (mongoose.models.Quarantine as mongoose.Model<QuarantineDoc>) ||
  mongoose.model<QuarantineDoc>('Quarantine', quarantineSchema);

export interface ServerBackupDoc {
  _id: mongoose.Types.ObjectId;
  guildId: string;
  /** Daily copies push out older daily ones; a copy made by hand only replaces the last one made by hand. */
  kind: 'daily' | 'manual';
  createdBy: string | null;
  roleCount: number;
  channelCount: number;
  /** Compressed JSON (see serverBackup.ts). */
  data: Buffer;
  createdAt: Date;
}

const serverBackupSchema = new Schema<ServerBackupDoc>(
  {
    guildId: { type: String, required: true },
    kind: { type: String, enum: ['daily', 'manual'], required: true },
    createdBy: { type: String, default: null },
    roleCount: { type: Number, required: true },
    channelCount: { type: Number, required: true },
    data: { type: Buffer, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'server_backups' }
);
serverBackupSchema.index({ guildId: 1, createdAt: -1 });
export const ServerBackupModel =
  (mongoose.models.ServerBackup as mongoose.Model<ServerBackupDoc>) ||
  mongoose.model<ServerBackupDoc>('ServerBackup', serverBackupSchema);
