import {
  AGREEMENT_DETAILS_MAX,
  AGREEMENT_KINDS,
  AGREEMENT_PARTY_MAX,
  AGREEMENT_PAYER_MAX,
} from '@tu-registry/shared';
import { type InferSchemaType, Schema, model } from 'mongoose';
import { cancellationSchema } from '../documents/document.model';
import { signerSchema } from '../documents/signer.schema';

/**
 * «Додаткова угода» (agreed 2026-11-27): to a contract, on a calculation («Розрахунок») of the
 * application. One valid agreement of each kind per calculation (an ordinary one and a tripartite
 * one, 2026-11-29); its number is unique among the contract's valid ones, whatever their kind. The cost in kopecks; dates are calendar dates (midnight UTC).
 */
const agreementSchema = new Schema(
  {
    applicationId: { type: Schema.Types.ObjectId, ref: 'Application', required: true },
    contractId: { type: Schema.Types.ObjectId, ref: 'Contract', required: true },
    invoiceId: { type: Schema.Types.ObjectId, ref: 'Invoice', required: true },
    // Chosen before the agreement is made, never changed (2026-11-29).
    kind: { type: String, enum: AGREEMENT_KINDS, default: 'REGULAR', required: true },
    agreementNumber: { type: Number, required: true, min: 1 },
    agreementDate: { type: Date, required: true },
    amountKopecks: { type: Number, required: true, min: 1 },
    // «у строк до …»; none by default.
    term: { type: Date, default: null },
    customerParty: { type: String, default: null, trim: true, maxlength: AGREEMENT_PARTY_MAX },
    customerDetails: { type: String, default: null, trim: true, maxlength: AGREEMENT_DETAILS_MAX },
    // A tripartite agreement's payer: the bill goes to it (2026-11-29).
    payer: { type: String, default: null, trim: true, maxlength: AGREEMENT_PAYER_MAX },
    payerParty: { type: String, default: null, trim: true, maxlength: AGREEMENT_PARTY_MAX },
    payerDetails: { type: String, default: null, trim: true, maxlength: AGREEMENT_DETAILS_MAX },
    // The operator's signer as signed: a copy of the department's (2026-11-27).
    signer: { type: signerSchema, default: undefined },
    // Not cancelled. A separate flag because a partial index cannot test for a missing field.
    active: { type: Boolean, default: true, required: true },
    cancellation: { type: cancellationSchema, default: undefined },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    version: { type: Number, default: 1, min: 1 },
  },
  { timestamps: true, versionKey: false, collection: 'agreements' },
);

agreementSchema.index({ applicationId: 1, agreementNumber: 1, createdAt: 1 });
agreementSchema.index(
  { invoiceId: 1, kind: 1 },
  { unique: true, partialFilterExpression: { active: true }, name: 'one_active_per_invoice_kind' },
);
agreementSchema.index(
  { contractId: 1, agreementNumber: 1 },
  { unique: true, partialFilterExpression: { active: true }, name: 'number_per_contract' },
);

export type AgreementData = InferSchemaType<typeof agreementSchema>;
export const Agreement = model('Agreement', agreementSchema);
