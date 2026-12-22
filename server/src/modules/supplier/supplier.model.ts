import { type InferSchemaType, Schema, model } from 'mongoose';

/**
 * The supplier's details on the bills the registry makes (agreed 2026-12-20): one document,
 * `_id: 'supplier'`, for the whole company. Changed by an admin only; a bill keeps a copy.
 */
const text = { type: String, required: true, trim: true };

const supplierSchema = new Schema(
  {
    _id: { type: String, required: true },
    name: text,
    iban: text,
    bank: text,
    edrpou: text,
    taxNumber: text,
    address: text,
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    version: { type: Number, default: 1, min: 1 },
  },
  { timestamps: true, versionKey: false, collection: 'settings' },
);

export const SUPPLIER_ID = 'supplier';
export type SupplierData = InferSchemaType<typeof supplierSchema>;
export const Supplier = model('Supplier', supplierSchema);
