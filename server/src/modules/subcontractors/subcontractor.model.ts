import { SUBCONTRACTOR_NAME_MAX, SUBCONTRACTOR_TEXT_MAX } from '@tu-registry/shared';
import { type InferSchemaType, Schema, model } from 'mongoose';

const text = (max: number) => ({ type: String, default: null, trim: true, maxlength: max });

/**
 * The register of subcontractors (agreed 2026-12-01): one for all departments, changed by an
 * admin. Deactivated, never deleted: a subcontract keeps a copy of the details it was made with.
 */
const subcontractorSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: SUBCONTRACTOR_NAME_MAX },
    vatPayer: { type: Boolean, required: true },
    director: { type: String, required: true, trim: true, maxlength: 150 },
    directorGenitive: { type: String, required: true, trim: true, maxlength: 150 },
    address: text(SUBCONTRACTOR_TEXT_MAX),
    iban: text(64),
    bank: text(SUBCONTRACTOR_NAME_MAX),
    mfo: text(20),
    edrpou: text(20),
    isActive: { type: Boolean, default: true, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, versionKey: false, collection: 'subcontractors' },
);

// «ТОВ "Спецмонтаж"» and «тов "спецмонтаж"» are one company; lists sort by name with it.
subcontractorSchema.index(
  { name: 1 },
  { unique: true, collation: { locale: 'uk', strength: 2 }, name: 'unique_name' },
);

export type SubcontractorData = InferSchemaType<typeof subcontractorSchema>;
export const Subcontractor = model('Subcontractor', subcontractorSchema);
