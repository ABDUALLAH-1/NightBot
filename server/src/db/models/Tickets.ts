import mongoose, { Schema } from 'mongoose';

/** The small record of one Ticket. What was said in it is never stored here (docs/adr/0001). */
export interface TicketDoc {
  _id: mongoose.Types.ObjectId;
  guildId: string;
  number: number;
  typeId: string;
  /** Kept, because staff can rename or delete the type later. */
  typeName: string;
  openerId: string;
  openerName: string;
  /** Missing for the moment between saving this record and making the channel. */
  channelId: string | null;
  /** The first message, which has the Claim and Close buttons. */
  messageId: string | null;
  active: boolean;
  /** Set while the Transcript is being saved, so a Ticket cannot be closed twice at once. */
  closingAt: Date | null;
  claimedBy: string | null;
  closedBy: string | null;
  closedAt: Date | null;
  closeReason: string;
  messageCount: number;
  transcriptUrl: string | null;
  createdAt: Date;
}

const ticketSchema = new Schema<TicketDoc>(
  {
    guildId: { type: String, required: true },
    number: { type: Number, required: true },
    typeId: { type: String, required: true },
    typeName: { type: String, required: true },
    openerId: { type: String, required: true },
    openerName: { type: String, default: '' },
    channelId: { type: String, default: null },
    messageId: { type: String, default: null },
    active: { type: Boolean, default: true },
    closingAt: { type: Date, default: null },
    claimedBy: { type: String, default: null },
    closedBy: { type: String, default: null },
    closedAt: { type: Date, default: null },
    closeReason: { type: String, default: '' },
    messageCount: { type: Number, default: 0 },
    transcriptUrl: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'tickets' }
);
// One open Ticket per member per type, however fast someone presses the button.
ticketSchema.index({ guildId: 1, openerId: 1, typeId: 1 }, { unique: true, partialFilterExpression: { active: true } });
ticketSchema.index({ guildId: 1, active: 1, createdAt: -1 });
ticketSchema.index({ guildId: 1, openerId: 1, createdAt: -1 });
export const TicketModel =
  (mongoose.models.Ticket as mongoose.Model<TicketDoc>) || mongoose.model<TicketDoc>('Ticket', ticketSchema);
