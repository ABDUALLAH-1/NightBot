import mongoose, { Schema } from 'mongoose';

export interface WalletDoc {
  guildId: string;
  userId: string;
  coins: number;
  /** The highest level already paid for, so no level pays twice. */
  paidLevel: number;
  lastDailyAt?: Date | null;
}

const walletSchema = new Schema<WalletDoc>(
  {
    guildId: { type: String, required: true },
    userId: { type: String, required: true },
    coins: { type: Number, default: 0 },
    paidLevel: { type: Number, default: 0 },
    lastDailyAt: { type: Date, default: null },
  },
  { versionKey: false, collection: 'wallets' }
);
walletSchema.index({ guildId: 1, userId: 1 }, { unique: true });
walletSchema.index({ guildId: 1, coins: -1 });
export const WalletModel =
  (mongoose.models.Wallet as mongoose.Model<WalletDoc>) || mongoose.model<WalletDoc>('Wallet', walletSchema);

/** A role bought in the shop. Kept so that it comes back after a rejoin and ends on time. */
export interface PurchaseDoc {
  guildId: string;
  userId: string;
  roleId: string;
  /** Null for a role bought for good. */
  endsAt: Date | null;
}

const purchaseSchema = new Schema<PurchaseDoc>(
  {
    guildId: { type: String, required: true },
    userId: { type: String, required: true },
    roleId: { type: String, required: true },
    endsAt: { type: Date, default: null },
  },
  { versionKey: false, collection: 'shop_purchases' }
);
purchaseSchema.index({ guildId: 1, userId: 1, roleId: 1 }, { unique: true });
purchaseSchema.index({ endsAt: 1 });
export const PurchaseModel =
  (mongoose.models.Purchase as mongoose.Model<PurchaseDoc>) || mongoose.model<PurchaseDoc>('Purchase', purchaseSchema);
