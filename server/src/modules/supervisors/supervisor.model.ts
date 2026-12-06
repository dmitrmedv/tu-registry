import { SUPERVISOR_NAME_MAX } from '@tu-registry/shared';
import { type InferSchemaType, Schema, model } from 'mongoose';

/**
 * The people responsible for the installation works (agreed 2026-12-02), each of an installation
 * organization: one register for all departments, changed by an admin. Deactivated, never
 * deleted: an installation keeps the name.
 */
const supervisorSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: 'InstallationOrganization',
      required: true,
    },
    fullName: { type: String, required: true, trim: true, maxlength: SUPERVISOR_NAME_MAX },
    isActive: { type: Boolean, default: true, required: true },
    // None for the first ones, put in by `db:migrate`.
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, versionKey: false, collection: 'supervisors' },
);

// «Тімофєєв С.О.» and «тімофєєв с.о.» are one person of an organization.
supervisorSchema.index(
  { organizationId: 1, fullName: 1 },
  {
    unique: true,
    collation: { locale: 'uk', strength: 2 },
    name: 'unique_full_name_per_organization',
  },
);

export type SupervisorData = InferSchemaType<typeof supervisorSchema>;
export const Supervisor = model('Supervisor', supervisorSchema);
