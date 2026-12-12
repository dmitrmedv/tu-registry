import {
  COMMENT_MAX,
  CONNECTION_POINTS,
  CONNECTION_TYPES,
  GAS_FLOW_MAX,
  GAS_PRESSURES,
  RESPONSIBLE_PARTIES,
  TU_ADDRESS_MAX,
  TU_CUSTOMER_MAX,
  TU_NUMBER_MAX,
} from '@tu-registry/shared';
import { type InferSchemaType, Schema, model } from 'mongoose';
import { cancellationSchema } from '../documents/document.model';
import { scanRecordSchema } from '../scans/scanRecord.schema';

/**
 * Technical conditions prepared for an application (stage 17.4). One valid set per
 * application; cancelled ones stay in history. Dates are calendar dates (midnight UTC).
 */
const technicalConditionsSchema = new Schema(
  {
    applicationId: { type: Schema.Types.ObjectId, ref: 'Application', required: true },
    tuNumber: { type: String, required: true, trim: true, maxlength: TU_NUMBER_MAX },
    preparedDate: { type: Date, required: true },
    engineer: { type: Schema.Types.ObjectId, ref: 'Engineer', required: true },
    // As it was when chosen: renaming or deactivating the engineer changes no history.
    engineerName: { type: String, required: true },
    // m³/h.
    // Gas flow, pressure and point may be null for a reconstruction (2026-11-26); the schemas in
    // packages/shared and the service require them for the other connection types.
    gasFlow: { type: Number, default: null, min: 0.001, max: GAS_FLOW_MAX },
    connectionType: { type: String, enum: CONNECTION_TYPES, required: true },
    gasPressure: { type: String, enum: GAS_PRESSURES, default: null },
    connectionPoint: { type: String, enum: CONNECTION_POINTS, default: null },
    // «Замовник за ТУ», «Адреса за ТУ»: as written in the conditions (stage 19).
    customer: { type: String, required: true, trim: true, maxlength: TU_CUSTOMER_MAX },
    address: { type: String, required: true, trim: true, maxlength: TU_ADDRESS_MAX },
    // Who develops the project and who sets up the meter by the conditions; a comment
    // (2026-12-12). Missing in older sets (null in the DTO).
    projectDeveloper: { type: String, enum: RESPONSIBLE_PARTIES, default: null },
    meterInstaller: { type: String, enum: RESPONSIBLE_PARTIES, default: null },
    comment: { type: String, trim: true, maxlength: COMMENT_MAX, default: null },
    scan: { type: scanRecordSchema, default: undefined },
    previousScans: { type: [scanRecordSchema], default: [] },
    cancellation: { type: cancellationSchema, default: undefined },
    // Not cancelled. A separate flag because a partial index cannot test for a missing field.
    active: { type: Boolean, default: true, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    version: { type: Number, default: 1, min: 1 },
  },
  { timestamps: true, versionKey: false, collection: 'technicalConditions' },
);

// The final guarantee of "one valid technical conditions per application".
technicalConditionsSchema.index(
  { applicationId: 1 },
  { unique: true, partialFilterExpression: { active: true }, name: 'one_active_per_application' },
);
technicalConditionsSchema.index({ applicationId: 1, preparedDate: 1, createdAt: 1 });

export type TechnicalConditionsData = InferSchemaType<typeof technicalConditionsSchema>;
export const TechnicalConditions = model('TechnicalConditions', technicalConditionsSchema);
