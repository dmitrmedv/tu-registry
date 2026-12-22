import { CONNECTION_TYPES, SUBCONTRACT_NUMBER_MAX } from '@tu-registry/shared';
import { type InferSchemaType, Schema, model } from 'mongoose';
import { cancellationSchema } from '../documents/document.model';
import { scanRecordSchema } from '../scans/scanRecord.schema';
import { signerSchema } from '../documents/signer.schema';

const text = { type: String, default: null };

/** The subcontractor's details as the subcontract was made with (the register may change). */
const detailsSchema = new Schema(
  {
    name: { type: String, required: true },
    vatPayer: { type: Boolean, required: true },
    director: { type: String, required: true },
    directorGenitive: { type: String, required: true },
    address: text,
    iban: text,
    bank: text,
    mfo: text,
    edrpou: text,
  },
  { _id: false },
);

/**
 * «Договір субпідряду» (agreed 2026-12-01): after the valid TU and a contract with the customer;
 * one valid per calculation (its additional agreement, 2026-12-13), a standard connection's one
 * per application. Dates are calendar dates (midnight UTC); the sum is in kopecks.
 */
const subcontractSchema = new Schema(
  {
    applicationId: { type: Schema.Types.ObjectId, ref: 'Application', required: true },
    technicalConditionsId: {
      type: Schema.Types.ObjectId,
      ref: 'TechnicalConditions',
      required: true,
    },
    connectionType: { type: String, enum: CONNECTION_TYPES, required: true },
    // The calculation whose additional agreement it is made to (2026-12-13); none for a standard
    // connection's and in the subcontracts before.
    invoiceId: { type: Schema.Types.ObjectId, ref: 'Invoice', default: null },
    // The application's department: whose numbering it is in.
    department: { type: String, required: true },
    contractNumber: { type: String, required: true, trim: true, maxlength: SUBCONTRACT_NUMBER_MAX },
    // The number as a number when it is one («3526»): the next is the largest + 1.
    sequence: { type: Number, default: null, min: 1 },
    contractDate: { type: Date, required: true },
    amountKopecks: { type: Number, required: true, min: 1 },
    workDays: { type: Number, required: true, min: 1 },
    subcontractorId: { type: Schema.Types.ObjectId, ref: 'Subcontractor', required: true },
    subcontractor: { type: detailsSchema, required: true },
    // The general contractor's signer as signed: a copy of the department's (2026-12-01).
    signer: { type: signerSchema, default: undefined },
    // The register's signer it was copied from (2026-12-02).
    signerId: { type: Schema.Types.ObjectId, ref: 'Signer', default: null },
    // The signed scan (PDF), the estimate (.imd) and its scan (PDF): one of each.
    scan: { type: scanRecordSchema, default: undefined },
    estimate: { type: scanRecordSchema, default: undefined },
    estimateScan: { type: scanRecordSchema, default: undefined },
    // False once cancelled: one valid subcontract per calculation.
    active: { type: Boolean, default: true, required: true },
    cancellation: { type: cancellationSchema, default: undefined },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    version: { type: Number, default: 1, min: 1 },
  },
  { timestamps: true, versionKey: false, collection: 'subcontracts' },
);

subcontractSchema.index({ applicationId: 1, contractDate: 1, createdAt: 1 });
// One valid per calculation (2026-12-13); without one (a standard connection, or one made before)
// the key is null: one valid per application, as it was.
subcontractSchema.index(
  { applicationId: 1, invoiceId: 1 },
  { unique: true, partialFilterExpression: { active: true }, name: 'one_valid_per_calculation' },
);
// The next number is the department's largest + 1, cancelled ones included; no number twice.
subcontractSchema.index(
  { department: 1, sequence: -1 },
  {
    unique: true,
    partialFilterExpression: { sequence: { $gte: 1 } },
    name: 'one_number_per_department',
  },
);

export type SubcontractData = InferSchemaType<typeof subcontractSchema>;
export const Subcontract = model('Subcontract', subcontractSchema);
