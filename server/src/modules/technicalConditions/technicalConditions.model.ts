import {
  COMMENT_MAX,
  CONNECTION_POINTS,
  CONNECTION_TYPES,
  GAS_FLOW_MAX,
  GAS_PRESSURES,
  OVERDUE_REASON_MAX,
  RESPONSIBLE_PARTIES,
  TU_ADDRESS_MAX,
  TU_OBJECT_TEXT_MAX,
  TU_CUSTOMER_MAX,
  TU_NUMBER_MAX,
} from '@tu-registry/shared';
import { type InferSchemaType, Schema, model } from 'mongoose';
import { cancellationSchema } from '../documents/document.model';
import { scanRecordSchema } from '../scans/scanRecord.schema';

/**
 * The work of the price protocol chosen for the conditions and its price (2026-12-21): a copy, as
 * it was when chosen, so later changes of the protocols change no set entered.
 */
const priceSchema = new Schema(
  {
    protocolId: { type: Schema.Types.ObjectId, ref: 'PriceProtocol', required: true },
    protocolNumber: { type: String, required: true },
    protocolDate: { type: Date, required: true },
    itemId: { type: Schema.Types.ObjectId, required: true },
    code: { type: String, required: true },
    name: { type: String, required: true },
    // With VAT: the payment for the conditions is this sum.
    amountKopecks: { type: Number, required: true, min: 1 },
  },
  { _id: false },
);

/**
 * Technical conditions prepared for an application (stage 17.4). One valid set per
 * application; cancelled ones stay in history. Dates are calendar dates (midnight UTC).
 */
const technicalConditionsSchema = new Schema(
  {
    applicationId: { type: Schema.Types.ObjectId, ref: 'Application', required: true },
    // Given once the conditions are agreed and registered (2026-12-19): until dated they are
    // not prepared.
    tuNumber: { type: String, default: null, trim: true, maxlength: TU_NUMBER_MAX },
    preparedDate: { type: Date, default: null },
    // Numbering (2026-12-19): the application's department and the TU date's year, set with
    // the number; a number is unique in both.
    department: { type: String, default: undefined },
    tuYear: { type: Number, default: undefined },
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
    // «Назва», «Функціональне призначення» (2026-12-16): missing in older sets.
    objectName: { type: String, default: null, trim: true, maxlength: TU_OBJECT_TEXT_MAX },
    functionalPurpose: { type: String, default: null, trim: true, maxlength: TU_OBJECT_TEXT_MAX },
    // Where the capacity is provided, the connection and the metering points (2026-12-19):
    // missing in older sets.
    capacityLocation: { type: String, default: null, trim: true, maxlength: TU_OBJECT_TEXT_MAX },
    objectConnectionPoint: {
      type: String,
      default: null,
      trim: true,
      maxlength: TU_OBJECT_TEXT_MAX,
    },
    meteringPoint: { type: String, default: null, trim: true, maxlength: TU_OBJECT_TEXT_MAX },
    // Who develops the project and who sets up the meter by the conditions; a comment
    // (2026-12-12). Missing in older sets (null in the DTO).
    projectDeveloper: { type: String, enum: RESPONSIBLE_PARTIES, default: null },
    meterInstaller: { type: String, enum: RESPONSIBLE_PARTIES, default: null },
    comment: { type: String, trim: true, maxlength: COMMENT_MAX, default: null },
    // Missing in older sets and for a standard connection (no payment for its conditions).
    price: { type: priceSchema, default: undefined },
    scan: { type: scanRecordSchema, default: undefined },
    previousScans: { type: [scanRecordSchema], default: [] },
    // The conditions as a Word document (.docx, 2026-12-19): optional, one.
    document: { type: scanRecordSchema, default: undefined },
    cancellation: { type: cancellationSchema, default: undefined },
    // Prepared after its term by the head of the ВТВ: why (2026-12-19).
    overdueReason: { type: String, trim: true, maxlength: OVERDUE_REASON_MAX, default: undefined },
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
// Whether a price protocol priced any set, before it is deleted (2026-12-21).
technicalConditionsSchema.index({ 'price.protocolId': 1 }, { sparse: true });
// No TU number twice in a year in a department (2026-12-19); older sets without the year aside.
technicalConditionsSchema.index(
  { department: 1, tuYear: 1, tuNumber: 1 },
  {
    unique: true,
    partialFilterExpression: { tuYear: { $type: 'number' }, tuNumber: { $type: 'string' } },
    name: 'tu_number_per_year',
  },
);

export type TechnicalConditionsData = InferSchemaType<typeof technicalConditionsSchema>;
export const TechnicalConditions = model('TechnicalConditions', technicalConditionsSchema);
