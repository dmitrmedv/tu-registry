import { INSTALLATION_KINDS } from '@tu-registry/shared';
import { type InferSchemaType, Schema, model } from 'mongoose';
import { cancellationSchema } from '../documents/document.model';

/**
 * «Монтаж» (agreed 2026-12-02): the works by an installation organization of Odesagaz (МД,
 * СВП, …) — the external or the internal networks, or a reconstruction. One valid of each
 * kind per application; the transfer date is a calendar date (midnight UTC).
 */
const installationSchema = new Schema(
  {
    applicationId: { type: Schema.Types.ObjectId, ref: 'Application', required: true },
    kind: { type: String, enum: INSTALLATION_KINDS, required: true },
    // The calculation whose additional agreement the external networks are made to (2026-12-13).
    invoiceId: { type: Schema.Types.ObjectId, ref: 'Invoice', default: null },
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: 'InstallationOrganization',
      required: true,
    },
    // The names as chosen: the register may change them later.
    organizationName: { type: String, required: true },
    organizationShortName: { type: String, required: true },
    transferDate: { type: Date, required: true },
    workDays: { type: Number, required: true, min: 1 },
    supervisorId: { type: Schema.Types.ObjectId, ref: 'Supervisor', required: true },
    // The name as chosen: the register may change it later.
    supervisorName: { type: String, required: true },
    // False once cancelled: one valid installation of each kind per application.
    active: { type: Boolean, default: true, required: true },
    cancellation: { type: cancellationSchema, default: undefined },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    version: { type: Number, default: 1, min: 1 },
  },
  { timestamps: true, versionKey: false, collection: 'installations' },
);

installationSchema.index({ applicationId: 1, transferDate: 1, createdAt: 1 });
// One valid of each kind (2026-12-02) per calculation (2026-12-13); without one (the internal
// networks, a standard connection, the ones before) the key is null: per application, as it was.
installationSchema.index(
  { applicationId: 1, kind: 1, invoiceId: 1 },
  {
    unique: true,
    partialFilterExpression: { active: true },
    name: 'one_valid_per_kind_calculation',
  },
);

export type InstallationData = InferSchemaType<typeof installationSchema>;
export const Installation = model('Installation', installationSchema);
