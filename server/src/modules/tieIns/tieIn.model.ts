import { type InferSchemaType, Schema, model } from 'mongoose';
import { cancellationSchema } from '../documents/document.model';
import { scanRecordSchema } from '../scans/scanRecord.schema';

/**
 * «Врізка» (2026-12-06): the tie-in by a department of the installation register (МД, СВП, …),
 * or none (a non-standard connection with more capacity). One valid per application; the
 * tie-in date is a calendar date (midnight UTC), empty until it is done.
 */
const tieInSchema = new Schema(
  {
    applicationId: { type: Schema.Types.ObjectId, ref: 'Application', required: true },
    // None — without a tie-in.
    organizationId: { type: Schema.Types.ObjectId, ref: 'InstallationOrganization', default: null },
    // The names as chosen: the register may change them later.
    organizationName: { type: String, default: null },
    organizationShortName: { type: String, default: null },
    tieInDate: { type: Date, default: null },
    // The day it was entered (Kyiv), kept as it was.
    enteredDate: { type: Date, required: true },
    // The scheme, the form N and the act of the connection service (PDF): one of each.
    scheme: { type: scanRecordSchema, default: undefined },
    formN: { type: scanRecordSchema, default: undefined },
    act: { type: scanRecordSchema, default: undefined },
    // False once cancelled: one valid tie-in per application.
    active: { type: Boolean, default: true, required: true },
    cancellation: { type: cancellationSchema, default: undefined },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    version: { type: Number, default: 1, min: 1 },
  },
  { timestamps: true, versionKey: false, collection: 'tieIns' },
);

tieInSchema.index({ applicationId: 1, createdAt: 1 });
tieInSchema.index(
  { applicationId: 1 },
  { unique: true, partialFilterExpression: { active: true }, name: 'one_valid_per_application' },
);

export type TieInData = InferSchemaType<typeof tieInSchema>;
export const TieIn = model('TieIn', tieInSchema);
