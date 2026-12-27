import {
  CLARIFICATION_METHODS,
  CLARIFICATION_NOTE_MAX,
  INCOMING_NUMBER_MAX,
  OUTGOING_NUMBER_MAX,
  OVERDUE_REASON_MAX,
  RESPONSE_DESCRIPTION_MAX,
} from '@tu-registry/shared';
import { type InferSchemaType, Schema, model } from 'mongoose';
import { cancellationSchema } from '../documents/document.model';
import { scanRecordSchema } from '../scans/scanRecord.schema';

/**
 * A response to an application (stage 17.3), when technical conditions cannot be prepared
 * yet. One valid per application (2026-12-26); it does not close it. Dates are calendar dates (midnight UTC).
 */
const responseSchema = new Schema(
  {
    applicationId: { type: Schema.Types.ObjectId, ref: 'Application', required: true },
    outgoingNumber: { type: String, required: true, trim: true, maxlength: OUTGOING_NUMBER_MAX },
    // The department and year a whole number belongs to (2026-12-26); none for an older number.
    department: { type: String, default: undefined },
    numberYear: { type: Number, default: undefined },
    responseDate: { type: Date, required: true },
    engineer: { type: Schema.Types.ObjectId, ref: 'Engineer', required: true },
    // As it was when chosen: renaming or deactivating the engineer changes no history.
    engineerName: { type: String, required: true },
    // The list of remarks (2026-12-26): asked for by the API, absent in responses from before
    // and imported ones.
    description: {
      type: String,
      trim: true,
      maxlength: RESPONSE_DESCRIPTION_MAX,
      default: undefined,
    },
    // The day the customer clarified the data: processing goes on. Since 2026-12-27 with how it
    // was done (a letter or orally), the letter's incoming number, what was said and when the
    // day was entered here.
    documentsReceivedAt: { type: Date, default: undefined },
    clarificationMethod: { type: String, enum: CLARIFICATION_METHODS, default: undefined },
    incomingNumber: {
      type: String,
      trim: true,
      maxlength: INCOMING_NUMBER_MAX,
      default: undefined,
    },
    clarificationNote: {
      type: String,
      trim: true,
      maxlength: CLARIFICATION_NOTE_MAX,
      default: undefined,
    },
    clarificationEnteredAt: { type: Date, default: undefined },
    // Entered by mistake and cancelled with a reason (2026-12-27): kept, no part of the clock.
    cancelledClarifications: {
      type: [
        new Schema(
          {
            method: { type: String, enum: CLARIFICATION_METHODS, default: undefined },
            incomingNumber: { type: String, default: undefined },
            date: { type: Date, required: true },
            note: { type: String, default: undefined },
            enteredAt: { type: Date, default: undefined },
            cancellation: { type: cancellationSchema, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    // How it reached the customer (2026-12-11): sent by email (the date and the address), received
    // in person, or both. Marked by hand for now; sending from here may set them later.
    emailSentAt: { type: Date, default: undefined },
    emailSentTo: { type: String, default: undefined },
    handedOverAt: { type: Date, default: undefined },
    // The response as a Word document (.docx, 2026-12-26): optional, one.
    document: { type: scanRecordSchema, default: undefined },
    // The PDF of older responses.
    scan: { type: scanRecordSchema, default: undefined },
    // Replaced scans are kept: they were part of the processing.
    previousScans: { type: [scanRecordSchema], default: [] },
    cancellation: { type: cancellationSchema, default: undefined },
    // Given after its term by the head of the ВТВ: why (2026-12-19).
    overdueReason: { type: String, trim: true, maxlength: OVERDUE_REASON_MAX, default: undefined },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    version: { type: Number, default: 1, min: 1 },
  },
  { timestamps: true, versionKey: false },
);

responseSchema.index({ applicationId: 1, responseDate: 1, createdAt: 1 });
// No number twice in a year in a department (2026-12-26); older responses aside.
responseSchema.index(
  { department: 1, numberYear: 1, outgoingNumber: 1 },
  {
    unique: true,
    partialFilterExpression: { numberYear: { $type: 'number' } },
    name: 'response_number_per_year',
  },
);

export type ResponseData = InferSchemaType<typeof responseSchema>;
export const ApplicationResponse = model('ApplicationResponse', responseSchema);
