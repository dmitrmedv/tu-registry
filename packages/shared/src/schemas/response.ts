import { z } from 'zod';
import { CLARIFICATION_METHODS, type ClarificationMethod } from '../enums';
import type { ScanDto } from '../scan';

/**
 * A response to an application (stage 17.3): given when technical conditions cannot be
 * prepared yet. One valid per application (2026-12-26); it does not close it.
 */
export const OUTGOING_NUMBER_MAX = 50;
export const RESPONSE_DESCRIPTION_MAX = 5000;
export const CANCEL_REASON_MIN = 3;
export const CANCEL_REASON_MAX = 500;

/**
 * A whole number from 1, anew each year in each department (2026-12-26), as the TU's. Responses
 * from before keep numbers like «125/01-15».
 */
const WHOLE_NUMBER = /^0*[1-9]\d{0,8}$/;
const WHOLE_NUMBER_MESSAGE = 'Номер відповіді — ціле число від 1';
const outgoingNumberField = z
  .string(WHOLE_NUMBER_MESSAGE)
  .trim()
  .regex(WHOLE_NUMBER, WHOLE_NUMBER_MESSAGE)
  .transform((value) => String(Number(value)));
const documentDateField = z.iso.date('Вкажіть коректну дату');
const engineerField = z.string('Оберіть інженера').regex(/^[a-f\d]{24}$/i, 'Оберіть інженера');
const versionField = z.number('Відсутня версія документа').int().min(1);

/**
 * Why a document is dated after its term (2026-12-19): asked of the head of the ВТВ (and of
 * others but an engineer, who cannot save it) when the date is past the deadline; ignored
 * otherwise. Blank is "not given".
 */
export const OVERDUE_REASON_MAX = 500;
export const overdueReasonField = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
  z
    .string()
    .trim()
    .min(3, 'Вкажіть причину прострочення')
    .max(OVERDUE_REASON_MAX, `Причина: не більше ${OVERDUE_REASON_MAX} символів`)
    .nullish(),
);

/**
 * «Перелік зауважень» (2026-12-26, first «Короткий зміст відповіді»): the request lists every
 * remark at once, as the Gas Distribution Systems Code asks. Responses from before may have none.
 */
const descriptionField = z
  .string('Вкажіть перелік зауважень')
  .trim()
  .min(1, 'Вкажіть перелік зауважень')
  .max(
    RESPONSE_DESCRIPTION_MAX,
    `Перелік зауважень: не більше ${RESPONSE_DESCRIPTION_MAX} символів`,
  );

/**
 * The response is written to the application's executor (2026-12-26), as the TU are: `engineer`
 * only counts for an application nobody is assigned to (older clients).
 */
export const createResponseSchema = z
  .object({
    /** Typed by hand; not given, the server takes the smallest free one. */
    outgoingNumber: outgoingNumberField.optional(),
    responseDate: documentDateField,
    engineer: engineerField.optional(),
    description: descriptionField,
    overdueReason: overdueReasonField,
  })
  .strict();

/**
 * How the response reached the customer (2026-12-11): sent by email on a date to one of the
 * application's addresses, received in person on a date, or both (sent, then collected).
 */
export const deliveryEmailField = z
  .string('Оберіть адресу')
  .trim()
  .toLowerCase()
  .pipe(z.email('Оберіть адресу'));

/**
 * The customer clarified what the response asked for (2026-12-27): the TU term goes on from the
 * day after `date`. By a letter — its incoming number, given by the office, and the day it came;
 * orally — the day of the talk (not of a meeting agreed in it) and what was said, the only trace.
 */
export const INCOMING_NUMBER_MAX = 50;
export const CLARIFICATION_NOTE_MAX = 1000;
const blankToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;
export const clarificationSchema = z
  .object({
    method: z.enum(CLARIFICATION_METHODS, { error: 'Оберіть спосіб' }),
    incomingNumber: z.preprocess(
      blankToUndefined,
      z
        .string()
        .trim()
        .max(INCOMING_NUMBER_MAX, `Номер: не більше ${INCOMING_NUMBER_MAX} символів`)
        .optional(),
    ),
    date: documentDateField,
    note: z.preprocess(
      blankToUndefined,
      z
        .string()
        .trim()
        .max(CLARIFICATION_NOTE_MAX, `Зміст: не більше ${CLARIFICATION_NOTE_MAX} символів`)
        .optional(),
    ),
  })
  .strict()
  .refine((data) => data.method !== 'LETTER' || data.incomingNumber, {
    message: 'Вкажіть вхідний номер листа',
    path: ['incomingNumber'],
  })
  .refine((data) => data.method !== 'ORAL' || data.note, {
    message: 'Вкажіть, що уточнив замовник',
    path: ['note'],
  })
  // A talk has no number.
  .transform((data) => (data.method === 'ORAL' ? { ...data, incomingNumber: undefined } : data));

/** The end of the TU term if the customer clarified on `date`; null — unknown or not counted. */
export const clarificationDueQuerySchema = z.object({ date: documentDateField });
export type ClarificationDueDto = { dueDate: string | null };

/**
 * A delivery date of null clears it. `clarification: null` deletes the clarification: by an admin
 * only, others cancel it with a reason.
 */
export const updateResponseSchema = z
  .object({
    version: versionField,
    outgoingNumber: outgoingNumberField.optional(),
    responseDate: documentDateField.optional(),
    engineer: engineerField.optional(),
    description: descriptionField.optional(),
    clarification: clarificationSchema.nullable().optional(),
    emailSentAt: documentDateField.nullable().optional(),
    /** Given with `emailSentAt`; cleared with it. */
    emailSentTo: deliveryEmailField.optional(),
    handedOverAt: documentDateField.nullable().optional(),
    overdueReason: overdueReasonField,
  })
  .strict()
  .refine((data) => Object.keys(data).some((key) => key !== 'version'), 'Немає змін для збереження')
  .refine((data) => !data.emailSentAt || data.emailSentTo, {
    message: 'Оберіть адресу',
    path: ['emailSentTo'],
  })
  .refine((data) => data.emailSentTo === undefined || data.emailSentAt, {
    message: 'Вкажіть дату надсилання',
    path: ['emailSentAt'],
  });

export const cancelDocumentSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(CANCEL_REASON_MIN, 'Вкажіть причину скасування')
      .max(CANCEL_REASON_MAX, `Причина: не більше ${CANCEL_REASON_MAX} символів`),
    version: versionField,
  })
  .strict();

export const restoreDocumentSchema = z.object({ version: versionField }).strict();

/** DELETE has no body: the version the admin saw comes in the query. */
export const deleteDocumentQuerySchema = z.object({
  version: z.coerce.number('Відсутня версія документа').int().min(1),
});

/** `file`: one of the document's earlier scans; the current one when absent. */
export const documentScanQuerySchema = z.object({
  file: z
    .string()
    .regex(/^[0-9a-f-]{36}$/, 'Некоректний файл')
    .optional(),
});

/**
 * The form's fields: no engineer to choose. A new response may leave the number to the server;
 * `savedNumber` — the number of the one being edited, valid as it is (an old «125/01-15»).
 */
export const responseFormSchema = (savedNumber?: string) =>
  createResponseSchema.omit({ engineer: true, outgoingNumber: true }).extend({
    outgoingNumber: z
      .string()
      .trim()
      .refine(
        (value) => WHOLE_NUMBER.test(value) || value === (savedNumber ?? ''),
        WHOLE_NUMBER_MESSAGE,
      ),
  });

/** The number a response dated `date` would get (2026-12-26). */
export const nextResponseNumberQuerySchema = z.object({
  date: z.iso.date('Вкажіть коректну дату'),
});
export type NextResponseNumberDto = { outgoingNumber: string };

export type CreateResponseInput = z.input<typeof createResponseSchema>;
export type UpdateResponseInput = z.input<typeof updateResponseSchema>;
export type ClarificationInput = z.input<typeof clarificationSchema>;
export type CancelDocumentInput = z.input<typeof cancelDocumentSchema>;

type Person = { id: string; fullName: string };

/** A replaced scan, kept: `id` opens it through GET …/scan?file=<id>. */
export type PreviousScanDto = ScanDto & { id: string };

/** Entered before 2026-12-27 as a date only: no method, number, text or time of entering. */
export type ClarificationDto = {
  method: ClarificationMethod | null;
  incomingNumber: string | null;
  date: string;
  note: string | null;
  enteredAt: string | null;
};

export type ResponseDto = {
  id: string;
  applicationId: string;
  outgoingNumber: string;
  responseDate: string;
  /** The engineer's name as it was when chosen. */
  engineer: Person;
  /** The list of remarks (2026-12-26); null in responses from before. */
  description: string | null;
  /** What the customer clarified after this response (2026-12-27). */
  clarification: ClarificationDto | null;
  /** Clarifications entered by mistake and cancelled (2026-12-27), in the order cancelled. */
  cancelledClarifications: (ClarificationDto & {
    cancellation: { reason: string; at: string; by: Person };
  })[];
  /** Sent to the customer by email (2026-12-11): the date and the address. */
  emailSentAt: string | null;
  emailSentTo: string | null;
  /** Received by the customer in person (2026-12-11). */
  handedOverAt: string | null;
  /** Working days from the registration date (not counted) to the response date. */
  workingDays: number;
  /** Why it was given after its term (2026-12-19). */
  overdueReason: string | null;
  /** The response as a Word document (2026-12-26), optional. */
  document: ScanDto | null;
  /** The PDF of older responses: the window takes a Word document only. */
  scan: ScanDto | null;
  previousScans: PreviousScanDto[];
  cancellation: { reason: string; at: string; by: Person } | null;
  createdBy: Person;
  createdAt: string;
  version: number;
};
