import {
  PRICE_ITEM_CODE_MAX,
  PRICE_ITEM_NAME_MAX,
  PRICE_PROTOCOL_NUMBER_MAX,
} from '@tu-registry/shared';
import { type InferSchemaType, Schema, model } from 'mongoose';

/**
 * The price protocol (agreed 2026-12-21): the cost of the technical conditions, changed by an
 * admin. A recount of the prices is a protocol of its own with its approval date (the number is
 * usually the same); a set of conditions keeps a copy of the work chosen, so the protocols may
 * change freely. The approval date is a calendar date (midnight UTC).
 */
const priceItemSchema = new Schema({
  code: { type: String, required: true, trim: true, maxlength: PRICE_ITEM_CODE_MAX },
  name: { type: String, required: true, trim: true, maxlength: PRICE_ITEM_NAME_MAX },
  // With VAT.
  priceKopecks: { type: Number, required: true, min: 1 },
});

const priceProtocolSchema = new Schema(
  {
    number: { type: String, required: true, trim: true, maxlength: PRICE_PROTOCOL_NUMBER_MAX },
    approvedDate: { type: Date, required: true },
    items: { type: [priceItemSchema], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    version: { type: Number, default: 1, min: 1 },
  },
  { timestamps: true, versionKey: false, collection: 'priceProtocols' },
);

// The protocol in force on a date is the latest approved on or before it: one per date.
priceProtocolSchema.index({ approvedDate: 1 }, { unique: true, name: 'unique_approved_date' });

export type PriceProtocolData = InferSchemaType<typeof priceProtocolSchema>;
export const PriceProtocol = model('PriceProtocol', priceProtocolSchema);
