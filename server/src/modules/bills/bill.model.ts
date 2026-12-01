import { BILL_LINES_MAX, BILL_NUMBER_MAX, BILL_PAYMENTS_MAX } from '@tu-registry/shared';
import { type InferSchemaType, Schema, model } from 'mongoose';
import { cancellationSchema } from '../documents/document.model';
import { scanRecordSchema } from '../scans/scanRecord.schema';

/**
 * One payment of a line (2026-12-01): a bill may be paid in parts. Its `_id` names it to its
 * receipt. The sum and date are required on input; a payment moved over from the single one of
 * before may lack either.
 */
const paymentSchema = new Schema({
  amountKopecks: { type: Number, default: null, min: 1 },
  date: { type: Date, default: null },
  // The payment receipt's scan (2026-11-25).
  receipt: { type: scanRecordSchema, default: undefined },
});

/**
 * What was entered for one line; its sum is the calculation's, never stored (2026-11-23).
 * Payments in kopecks; dates are calendar dates (midnight UTC).
 */
const lineSchema = new Schema(
  {
    key: { type: String, required: true },
    billNumber: { type: String, default: null, trim: true, maxlength: BILL_NUMBER_MAX },
    billDate: { type: Date, default: null },
    scan: { type: scanRecordSchema, default: undefined },
    payments: {
      type: [paymentSchema],
      default: [],
      validate: (payments: unknown[]) => payments.length <= BILL_PAYMENTS_MAX,
    },
  },
  { _id: false },
);

/**
 * «Рахунок» (agreed 2026-11-23): the bills under one additional agreement (a «Розрахунок») and a
 * contract of the application; one valid bill per agreement.
 */
const billSchema = new Schema(
  {
    applicationId: { type: Schema.Types.ObjectId, ref: 'Application', required: true },
    // None for a standard connection's bill (2026-11-29): it goes to the contract alone.
    invoiceId: { type: Schema.Types.ObjectId, ref: 'Invoice', default: undefined },
    contractId: { type: Schema.Types.ObjectId, ref: 'Contract', required: true },
    // A standard connection's bill: its one line is the contract's cost.
    standard: { type: Boolean, default: undefined },
    lines: {
      type: [lineSchema],
      default: [],
      validate: (lines: unknown[]) => lines.length <= BILL_LINES_MAX,
    },
    // Not cancelled. A separate flag because a partial index cannot test for a missing field.
    active: { type: Boolean, default: true, required: true },
    cancellation: { type: cancellationSchema, default: undefined },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    version: { type: Number, default: 1, min: 1 },
  },
  { timestamps: true, versionKey: false, collection: 'bills' },
);

billSchema.index({ applicationId: 1, createdAt: 1 });
// One valid bill per agreement; the standard ones, without an agreement, are left out.
billSchema.index(
  { invoiceId: 1 },
  {
    unique: true,
    partialFilterExpression: { active: true, invoiceId: { $exists: true } },
    name: 'one_active_per_agreement',
  },
);
// One valid bill per standard contract (2026-11-29).
billSchema.index(
  { contractId: 1 },
  {
    unique: true,
    partialFilterExpression: { active: true, standard: true },
    name: 'one_active_standard_per_contract',
  },
);

export type BillData = InferSchemaType<typeof billSchema>;
export const Bill = model('Bill', billSchema);
