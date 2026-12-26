import { z } from 'zod';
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
const deliveryEmailField = z
  .string('Оберіть адресу')
  .trim()
  .toLowerCase()
  .pipe(z.email('Оберіть адресу'));

/** `documentsReceivedAt: null` (and the delivery dates) clears a date entered by mistake. */
export const updateResponseSchema = z
  .object({
    version: versionField,
    outgoingNumber: outgoingNumberField.optional(),
    responseDate: documentDateField.optional(),
    engineer: engineerField.optional(),
    description: descriptionField.optional(),
    documentsReceivedAt: documentDateField.nullable().optional(),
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
export type CancelDocumentInput = z.input<typeof cancelDocumentSchema>;

type Person = { id: string; fullName: string };

/** A replaced scan, kept: `id` opens it through GET …/scan?file=<id>. */
export type PreviousScanDto = ScanDto & { id: string };

export type ResponseDto = {
  id: string;
  applicationId: string;
  outgoingNumber: string;
  responseDate: string;
  /** The engineer's name as it was when chosen. */
  engineer: Person;
  /** The list of remarks (2026-12-26); null in responses from before. */
  description: string | null;
  /** When the customer brought the missing documents after this response. */
  documentsReceivedAt: string | null;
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
