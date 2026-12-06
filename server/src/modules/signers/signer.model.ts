import { SIGNER_DOCUMENTS, SIGNER_FIELD_MAX } from '@tu-registry/shared';
import { type InferSchemaType, Schema, model } from 'mongoose';

const text = { type: String, default: null, trim: true, maxlength: SIGNER_FIELD_MAX };

/**
 * The general contractor's signers (agreed 2026-12-01): each department's own, several allowed;
 * per kind of document one is the default of the department (kept so by the service). A
 * document keeps a copy of its signer, so a signer is deactivated, never deleted.
 */
const signerSchema = new Schema(
  {
    department: { type: String, required: true },
    person: text,
    basis: text,
    position: text,
    name: text,
    city: text,
    documents: { type: [{ type: String, enum: SIGNER_DOCUMENTS }], default: [] },
    defaultFor: { type: [{ type: String, enum: SIGNER_DOCUMENTS }], default: [] },
    isActive: { type: Boolean, default: true, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, versionKey: false, collection: 'signers' },
);

signerSchema.index({ department: 1, isActive: 1 });

export type SignerData = InferSchemaType<typeof signerSchema>;
export const Signer = model('Signer', signerSchema);
