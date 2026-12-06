import { ORGANIZATION_NAME_MAX, ORGANIZATION_SHORT_NAME_MAX } from '@tu-registry/shared';
import { type InferSchemaType, Schema, model } from 'mongoose';

/**
 * The installation organizations of Odesagaz (agreed 2026-12-02): «Монтажна дільниця» (МД),
 * «Служба врізок та підключень» (СВП) and the like; their people are the supervisors. One
 * register for all departments, changed by an admin; deactivated, never deleted.
 */
const installationOrganizationSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: ORGANIZATION_NAME_MAX },
    shortName: { type: String, required: true, trim: true, maxlength: ORGANIZATION_SHORT_NAME_MAX },
    isActive: { type: Boolean, default: true, required: true },
    // None for the first ones, put in by `db:migrate`.
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, versionKey: false, collection: 'installationOrganizations' },
);

// «СВП» and «свп» are one organization: by either name.
const BY_NAME = { locale: 'uk', strength: 2 } as const;
installationOrganizationSchema.index(
  { name: 1 },
  { unique: true, collation: BY_NAME, name: 'unique_name' },
);
installationOrganizationSchema.index(
  { shortName: 1 },
  { unique: true, collation: BY_NAME, name: 'unique_short_name' },
);

export type InstallationOrganizationData = InferSchemaType<typeof installationOrganizationSchema>;
export const InstallationOrganization = model(
  'InstallationOrganization',
  installationOrganizationSchema,
);
