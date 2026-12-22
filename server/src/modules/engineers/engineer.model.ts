import { type InferSchemaType, Schema, model } from 'mongoose';

/**
 * An engineer of a department (stage 17.1), chosen in technical conditions and responses.
 * The department never changes; an engineer is deactivated, never deleted, so documents that
 * name them keep their history.
 */
const engineerSchema = new Schema(
  {
    fullName: { type: String, required: true, trim: true, minlength: 2, maxlength: 150 },
    department: { type: String, required: true, immutable: true },
    isActive: { type: Boolean, default: true, required: true },
    // The user who signs in as this engineer (2026-12-19, decision 104); none until linked.
    userId: { type: Schema.Types.ObjectId, ref: 'User' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, versionKey: false },
);

// "Бойко А." and "бойко а." are one engineer within a department; lists sort by name with it.
engineerSchema.index(
  { department: 1, fullName: 1 },
  { unique: true, collation: { locale: 'uk', strength: 2 } },
);

// A user is at most one engineer of a department; a VTV head may be one in several.
engineerSchema.index(
  { userId: 1, department: 1 },
  { unique: true, partialFilterExpression: { userId: { $type: 'objectId' } } },
);

export type EngineerData = InferSchemaType<typeof engineerSchema>;
export const Engineer = model('Engineer', engineerSchema);
