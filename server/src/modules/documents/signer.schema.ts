import { SIGNER_FIELD_MAX } from '@tu-registry/shared';
import { Schema } from 'mongoose';

const text = { type: String, default: null, trim: true, maxlength: SIGNER_FIELD_MAX };

/** The operator's signer of additional agreements (2026-11-27): of a department, of an agreement. */
export const signerSchema = new Schema(
  { person: text, basis: text, position: text, name: text, city: text },
  { _id: false },
);
