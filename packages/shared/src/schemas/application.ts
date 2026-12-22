import { z } from 'zod';
import {
  AREA_TYPES,
  type AreaType,
  SUBMISSION_METHODS,
  type SubmissionMethod,
  GASIFICATION_TYPES,
  type GasificationType,
  type ApplicationChangeAction,
  type ApplicationStatus,
  type HistoryDocumentKind,
  OBJECT_CATEGORIES,
  OBJECT_TYPES,
  type ObjectCategory,
  type ObjectType,
  type ProcessingStage,
  type RegistrationMode,
  RESPONSIBLE_PARTIES,
  type ResponsibleParty,
} from '../enums';
import type { Department } from '../departments';
import { normalizePhone } from '../phone';
import type { ScanDto } from '../scan';
import { departmentField } from '../departments';

const requiredText = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `${label}: обовʼязкове поле`)
    .max(max, `${label}: не більше ${max} символів`);

/** Optional text: an empty string means "not provided". */
const optionalText = (label: string, max: number) =>
  z
    .string()
    .trim()
    .max(max, `${label}: не більше ${max} символів`)
    .transform((value) => (value === '' ? undefined : value))
    .optional();

export const phoneField = z
  .string()
  .trim()
  .min(1, 'Телефон: обовʼязкове поле')
  .transform((value, ctx) => {
    const normalized = normalizePhone(value);
    if (!normalized) {
      ctx.addIssue({
        code: 'custom',
        message: 'Невірний формат номеру телефону',
      });
      return z.NEVER;
    }
    return normalized;
  });

/** Optional: an empty string means "no email". */
export const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'Email: не більше 254 символів')
  .refine((value) => value === '' || z.email().safeParse(value).success, 'Невірний email')
  .transform((value) => (value === '' ? undefined : value))
  .optional();

/**
 * Other phones and emails (2026-11-26): the main ones stay as they were (the phone required),
 * the others are kept in their own lists. One of each since 2026-12-11 (up to 5 before): older
 * records keep theirs until their list is changed.
 */
export const EXTRA_CONTACTS_MAX = 1;

/** The form sends an empty input for a row just added: it is not a contact. */
const withoutBlanks = (values: string[]) => values.filter((value) => value.trim() !== '');
const contactList = z.array(z.string('Вкажіть контакт текстом'), 'Вкажіть список контактів');

export const extraPhonesField = contactList
  .transform(withoutBlanks)
  .pipe(z.array(phoneField).max(EXTRA_CONTACTS_MAX, 'Додатковий телефон може бути лише один'));

export const extraEmailsField = contactList
  .transform(withoutBlanks)
  .pipe(
    z
      .array(
        z
          .string()
          .trim()
          .toLowerCase()
          .max(254, 'Email: не більше 254 символів')
          .pipe(z.email('Невірний email')),
      )
      .max(EXTRA_CONTACTS_MAX, 'Додатковий email може бути лише один'),
  );

type ContactsInput = {
  phone?: string;
  extraPhones?: string[];
  email?: string | null;
  extraEmails?: string[];
};

/** The same phone or email twice: marked on the repeated additional one. */
export const requireDistinctContacts = (data: ContactsInput, ctx: z.RefinementCtx) => {
  for (const [main, extra, field, message] of [
    [data.phone, data.extraPhones, 'extraPhones', 'Цей телефон уже вказано'],
    [data.email, data.extraEmails, 'extraEmails', 'Цей email уже вказано'],
  ] as const) {
    const seen = new Set(main ? [main] : []);
    extra?.forEach((value, index) => {
      if (seen.has(value)) ctx.addIssue({ code: 'custom', path: [field, index], message });
      seen.add(value);
    });
  }
};

export const OBJECT_CATEGORY_OTHER_MAX = 200;
export const SETTLEMENT_MAX = 100;
/** An address may be long (2026-12-05): longer than 500 characters happens. */
export const ADDRESS_MAX = 2000;
/** Line breaks typed or pasted into an address's box become spaces: an address is one line. */
export const oneLine = (text: string) => text.replace(/\s*[\r\n]+\s*/g, ' ');
export const COMMENT_MAX = 2000;
/** A personal account (domestic) or a contract number (non-domestic), as written: free text. */
export const ACCOUNT_NUMBER_MAX = 50;
/** The object's inventory number (2026-12-10), shown in the card's header as «інв. №». */
export const INVENTORY_NUMBER_MAX = 50;

/** «Замовник» or «Оператор ГРМ» for each part of the connection (2026-12-11). */
const partyField = () =>
  z.enum(RESPONSIBLE_PARTIES, { error: 'Оберіть: замовник чи оператор ГРМ' });

const objectCategoryField = z.enum(OBJECT_CATEGORIES, { error: 'Оберіть категорію обʼєкта' });
const otherRequired = 'Уточніть категорію обʼєкта';

const applicationFields = z.object({
  customer: requiredText('Замовник', 300),
  customerRepresentative: optionalText('Представник замовника', 300),
  phone: phoneField,
  email: emailField,
  extraPhones: extraPhonesField.default([]),
  extraEmails: extraEmailsField.default([]),
  // No longer asked for (2026-11-28): the address carries the settlement. Older records keep
  // theirs; an API client may still send one.
  settlement: optionalText('Населений пункт', SETTLEMENT_MAX),
  // The form's label (2026-11-28): «Адреса: обовʼязкове поле».
  objectAddress: requiredText('Адреса', ADDRESS_MAX).transform(oneLine),
  areaType: z.enum(AREA_TYPES, { error: 'Оберіть місцевість' }),
  // Required for new applications (2026-12-17); older ones have none until edited.
  submissionMethod: z.enum(SUBMISSION_METHODS, { error: 'Оберіть спосіб надання заяви' }),
  gasificationType: z.enum(GASIFICATION_TYPES, {
    error: 'Оберіть: нова газифікація чи реконструкція',
  }),
  objectType: z.enum(OBJECT_TYPES, { error: 'Оберіть тип обʼєкта' }),
  objectCategory: objectCategoryField,
  accountNumber: optionalText('Особовий рахунок / № договору', ACCOUNT_NUMBER_MAX),
  inventoryNumber: optionalText('Інвентарний номер', INVENTORY_NUMBER_MAX),
  // Used only with OTHER; the server drops it for any other category.
  objectCategoryOther: optionalText('Категорія', OBJECT_CATEGORY_OTHER_MAX),
  comment: optionalText('Коментар', COMMENT_MAX),
  // Required for new applications (2026-12-11); older ones have none until edited.
  projectDeveloper: partyField(),
  connectionContractor: partyField(),
  meterInstaller: partyField(),
  equipmentSupplier: partyField(),
  /** Admins choose where to register; users may only name their own (or omit it). */
  department: departmentField.optional(),
});

type CategoryInput = { objectCategory?: ObjectCategory; objectCategoryOther?: string | null };

/** "Інше" is only meaningful with the user's own wording. */
const requireOtherWording = (data: CategoryInput, ctx: z.RefinementCtx) => {
  if (data.objectCategory === 'OTHER' && !data.objectCategoryOther) {
    ctx.addIssue({ code: 'custom', path: ['objectCategoryOther'], message: otherRequired });
  }
};

export const createApplicationSchema = applicationFields.strict().superRefine((data, ctx) => {
  requireOtherWording(data, ctx);
  requireDistinctContacts(data, ctx);
});

export type CreateApplicationInput = z.input<typeof createApplicationSchema>;
export type CreateApplicationData = z.output<typeof createApplicationSchema>;

export const MAX_REG_SEQ = 999_999;

/**
 * Sequence number within a year, typed by the user as digits ("14"). The year comes from
 * the registration date, so "14" on a 2024 date becomes "14т/24".
 */
export const regSeqField = z.preprocess(
  // The form sends a string, an API client may send a number: one rule set for both.
  // (A z.union would replace these messages with a generic "Invalid input".)
  (value) => (typeof value === 'number' ? String(value) : value),
  z
    .string('Вкажіть порядковий номер')
    .trim()
    .min(1, { error: 'Вкажіть порядковий номер', abort: true })
    .regex(/^\d+$/, 'Вкажіть порядковий номер (лише цифри)')
    .transform(Number)
    .pipe(
      z
        .number()
        .min(1, 'Номер має бути більшим за нуль')
        .max(MAX_REG_SEQ, `Номер не може перевищувати ${MAX_REG_SEQ}`),
    ),
);

/** "YYYY-MM-DD" that is a real calendar date. */
export const regDateField = z.iso.date('Вкажіть коректну дату реєстрації');

/**
 * Manual (back-dated) registration. `today` is the Kyiv calendar date "YYYY-MM-DD":
 * the server passes its own (authoritative), the browser its own for instant hints.
 * `allowOtherWithoutWording`: the edit form of a record migrated to OTHER without wording,
 * which stays editable until someone touches its category (the server applies the same rule).
 */
export function manualApplicationSchema(
  today: string,
  { allowOtherWithoutWording = false }: { allowOtherWithoutWording?: boolean } = {},
) {
  return applicationFields
    .extend({
      regDate: regDateField.refine(
        (date) => date <= today,
        'Дата реєстрації не може бути пізнішою за сьогодні',
      ),
      regSeq: regSeqField,
    })
    .strict()
    .superRefine((data, ctx) => {
      if (!allowOtherWithoutWording) requireOtherWording(data, ctx);
      requireDistinctContacts(data, ctx);
    });
}

export type ManualApplicationInput = z.input<ReturnType<typeof manualApplicationSchema>>;
export type ManualApplicationData = z.output<ReturnType<typeof manualApplicationSchema>>;

const objectIdField = z.string().regex(/^[a-f\d]{24}$/i, 'Некоректний ідентифікатор');

/** Query for checking a manual number before saving; `excludeId` = the application being edited. */
export const manualNumberCheckSchema = z.object({
  regDate: regDateField,
  regSeq: regSeqField,
  excludeId: z.preprocess((v) => (v === '' ? undefined : v), objectIdField.optional()),
  /** Admins only (moving an application to another department); users check their own. */
  department: z.preprocess((v) => (v === '' ? undefined : v), departmentField.optional()),
});

/** Is "14т/24" free? `takenOn` is the registration date of the application holding it. */
export type ManualNumberCheckDto = {
  regNumber: string;
  available: boolean;
  takenOn: string | null;
};

/** Application as returned by the API. `regDate` is a calendar date "YYYY-MM-DD". */
export type ApplicationDto = {
  id: string;
  regNumber: string;
  regYear: number;
  regSeq: number;
  regDate: string;
  /** The author's department at registration; only an admin can change it. */
  department: Department;
  customer: string;
  customerRepresentative: string | null;
  phone: string;
  email: string | null;
  /** The other phones and emails (2026-11-26); empty when there are none. */
  extraPhones: string[];
  extraEmails: string[];
  /** Null only for records from before the field whose address could not be split. */
  settlement: string | null;
  objectAddress: string;
  /** Null only for records from before the field whose settlement gave no clue. */
  areaType: AreaType | null;
  /** Null only for records from before the field (2026-12-17). */
  submissionMethod: SubmissionMethod | null;
  /** Null only for records from before the field (2026-11-18). */
  gasificationType: GasificationType | null;
  objectType: ObjectType;
  objectCategory: ObjectCategory;
  /** Personal account (domestic) or contract number (non-domestic); reconstruction only. */
  accountNumber: string | null;
  /** Optional, for any application (2026-12-10). */
  inventoryNumber: string | null;
  /** The user's wording for OTHER; null for any other category (and for migrated records). */
  objectCategoryOther: string | null;
  comment: string | null;
  /** Who does each part of the connection (2026-12-11); null in older records. */
  projectDeveloper: ResponsibleParty | null;
  connectionContractor: ResponsibleParty | null;
  meterInstaller: ResponsibleParty | null;
  equipmentSupplier: ResponsibleParty | null;
  registrationMode: RegistrationMode;
  status: ApplicationStatus;
  createdBy: { id: string; fullName: string };
  annulment: { reason: string; at: string; by: { id: string; fullName: string } } | null;
  /** The scanned documents (PDF), if any. */
  scan: ScanDto | null;
  createdAt: string;
  updatedAt: string;
  /** Where the processing stands, derived from the responses and technical conditions. */
  stage: ProcessingStage;
  /** False for applications registered before deadlines were tracked: no overdue warnings. */
  deadlinesTracked: boolean;
  /** The engineer who prepares the TU and the response (2026-12-19); null until assigned. */
  assignment: ApplicationAssignmentDto | null;
  version: number;
};

export type ApplicationAssignmentDto = {
  engineerId: string;
  /** The engineer's name when assigned. */
  engineerName: string;
  assignedAt: string;
  assignedBy: { id: string; fullName: string };
};

/** Admins may ask for the hint of the department they are registering into. */
export const nextNumberQuerySchema = z.object({
  department: z.preprocess((v) => (v === '' ? undefined : v), departmentField.optional()),
});

/** A hint for the form; the number is not reserved. */
export type NextNumberDto = { regNumber: string; regYear: number; regSeq: number; regDate: string };

// ── Editing ───────────────────────────────────────────────────────────────────

/** Optimistic concurrency: the version the client saw; a newer one means someone else edited. */
const versionField = z.number('Відсутня версія заяви').int().min(1);

/** In an update, "" means "clear this optional field" (null), while omitting it means "unchanged". */
const clearableText = (label: string, max: number) =>
  z
    .string()
    .trim()
    .max(max, `${label}: не більше ${max} символів`)
    .transform((value) => (value === '' ? null : value));

const clearableEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'Email: не більше 254 символів')
  .refine((value) => value === '' || z.email().safeParse(value).success, 'Невірний email')
  .transform((value) => (value === '' ? null : value));

/**
 * Partial update: only the fields that changed. Registration date and number are optional too;
 * the year of the number always follows the (new or current) registration date.
 */
export function updateApplicationSchema(today: string) {
  return z
    .object({
      customer: applicationFields.shape.customer.optional(),
      customerRepresentative: clearableText('Представник замовника', 300).optional(),
      phone: phoneField.optional(),
      email: clearableEmail.optional(),
      // The whole list; [] clears it. Repeats of the main one are checked by the server.
      extraPhones: extraPhonesField.optional(),
      extraEmails: extraEmailsField.optional(),
      // "" clears it: the edit form merges an old settlement into the address.
      settlement: clearableText('Населений пункт', SETTLEMENT_MAX).optional(),
      objectAddress: applicationFields.shape.objectAddress.optional(),
      areaType: applicationFields.shape.areaType.optional(),
      submissionMethod: applicationFields.shape.submissionMethod.optional(),
      gasificationType: applicationFields.shape.gasificationType.optional(),
      objectType: applicationFields.shape.objectType.optional(),
      // Whether OTHER has its wording is checked by the server against the stored value
      // when only one of the two is sent.
      objectCategory: objectCategoryField.optional(),
      accountNumber: clearableText('Особовий рахунок / № договору', ACCOUNT_NUMBER_MAX).optional(),
      inventoryNumber: clearableText('Інвентарний номер', INVENTORY_NUMBER_MAX).optional(),
      objectCategoryOther: clearableText('Категорія', OBJECT_CATEGORY_OTHER_MAX).optional(),
      comment: clearableText('Коментар', COMMENT_MAX).optional(),
      projectDeveloper: applicationFields.shape.projectDeveloper.optional(),
      connectionContractor: applicationFields.shape.connectionContractor.optional(),
      meterInstaller: applicationFields.shape.meterInstaller.optional(),
      equipmentSupplier: applicationFields.shape.equipmentSupplier.optional(),
      regDate: regDateField
        .refine((date) => date <= today, 'Дата реєстрації не може бути пізнішою за сьогодні')
        .optional(),
      regSeq: regSeqField.optional(),
      // Admins only: moves the application (and its number) to another department.
      department: departmentField.optional(),
      version: versionField,
    })
    .strict()
    .refine(
      (data) => Object.keys(data).some((key) => key !== 'version'),
      'Немає змін для збереження',
    )
    .superRefine((data, ctx) => {
      if (data.objectCategoryOther !== undefined) requireOtherWording(data, ctx);
      requireDistinctContacts(data, ctx);
    });
}

export type UpdateApplicationInput = z.input<ReturnType<typeof updateApplicationSchema>>;
export type UpdateApplicationData = z.output<ReturnType<typeof updateApplicationSchema>>;

export const ANNUL_REASON_MIN = 3;

export const annulApplicationSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(ANNUL_REASON_MIN, 'Вкажіть причину анулювання')
      .max(500, 'Причина: не більше 500 символів'),
    version: versionField,
  })
  .strict();

export const restoreApplicationSchema = z.object({ version: versionField }).strict();

/** The head of the ВТВ chooses the engineer, or clears the choice with null (2026-12-19). */
export const assignApplicationSchema = z
  .object({ engineerId: objectIdField.nullable(), version: versionField })
  .strict();
export type AssignApplicationInput = z.infer<typeof assignApplicationSchema>;

/** Deletion is irreversible; the version guards against deleting what someone just changed. */
export const deleteApplicationQuerySchema = z.object({
  version: z.coerce.number('Відсутня версія заяви').int().min(1),
});

export const OBJECT_CATEGORY_OTHER_REQUIRED = otherRequired;

export type AnnulApplicationInput = z.infer<typeof annulApplicationSchema>;

/**
 * One saved change of an application or of one of its documents (`document`): who, when, and
 * each field's old → new value.
 */
export type ApplicationChangeDto = {
  id: string;
  action: ApplicationChangeAction;
  /** The document changed, with its number as it was then; null — the application itself. */
  document: { kind: HistoryDocumentKind; id: string; number: string } | null;
  changedAt: string;
  changedBy: { id: string; fullName: string };
  changes: { field: string; oldValue: unknown; newValue: unknown }[];
};
