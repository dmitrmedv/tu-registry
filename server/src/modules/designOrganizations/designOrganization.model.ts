import { PROJECT_ORGANIZATION_MAX } from '@tu-registry/shared';
import { type InferSchemaType, Schema, model } from 'mongoose';

/**
 * The register of design organizations (agreed 2026-12-12): one for all departments, changed by
 * an admin. The license date is a calendar date (midnight UTC). Never deleted: a project keeps
 * the name it was entered with.
 */
const designOrganizationSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: PROJECT_ORGANIZATION_MAX },
    licenseValidUntil: { type: Date, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, versionKey: false, collection: 'designOrganizations' },
);

// «ТОВ "Проєктбуд"» and «тов "проєктбуд"» are one company; lists sort by name with it.
designOrganizationSchema.index(
  { name: 1 },
  { unique: true, collation: { locale: 'uk', strength: 2 }, name: 'unique_name' },
);

export type DesignOrganizationData = InferSchemaType<typeof designOrganizationSchema>;
export const DesignOrganization = model('DesignOrganization', designOrganizationSchema);
