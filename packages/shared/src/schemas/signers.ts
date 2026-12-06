import { z } from 'zod';
import { type Department, departmentField } from '../departments';
import { SIGNER_FIELD_MAX } from './signer';

/**
 * The register of the general contractor's signers (agreed 2026-12-01): each department has its
 * own, several if need be; for each kind of document one of them is the default, put into every
 * new document of the department (it may be changed there: a document keeps a copy as signed).
 * An admin changes the signers of every department; a user allowed to (`canManageSigners`) —
 * of their own department only. Deactivated, never deleted.
 */
export const SIGNER_DOCUMENTS = ['AGREEMENT', 'SUBCONTRACT'] as const;
export type SignerDocument = (typeof SIGNER_DOCUMENTS)[number];

export const SIGNER_DOCUMENT_LABELS: Record<SignerDocument, string> = {
  AGREEMENT: 'Додаткові угоди',
  SUBCONTRACT: 'Договори субпідряду',
};

const blankToNull = (value: unknown) =>
  value === undefined || (typeof value === 'string' && value.trim() === '') ? null : value;
const required = (message: string) =>
  z
    .string(message)
    .trim()
    .min(1, message)
    .max(SIGNER_FIELD_MAX, `Не більше ${SIGNER_FIELD_MAX} символів`);
const optional = z
  .preprocess(
    blankToNull,
    z.string().trim().max(SIGNER_FIELD_MAX, `Не більше ${SIGNER_FIELD_MAX} символів`).nullable(),
  )
  .default(null);
const documents = (message: string) =>
  z
    .array(z.enum(SIGNER_DOCUMENTS, 'Невідомий вид документа'))
    .refine((list) => new Set(list).size === list.length, 'Вид документа вказано двічі')
    .refine((list) => list.length > 0, message);

const fields = {
  department: departmentField,
  /** After «в особі»: «технічного директора Ладиги М.В.». */
  person: required('Вкажіть, в особі кого'),
  /** After «на підставі»: «довіреності №188 від «25» грудня 2025 року». */
  basis: required('Вкажіть, на підставі чого'),
  /** Above the signature, line by line: «Технічний директор» / «АТ «Одесагаз»». */
  position: optional,
  /** By the signature: «М.В. Ладига». */
  name: required('Вкажіть підпис (ініціали, прізвище)'),
  /** Where it is signed: «м. Одеса». */
  city: optional,
  /** Which documents they sign. */
  documents: documents('Оберіть, які документи підписує'),
  /** Of those, the documents they are the default for (one default per department and kind). */
  defaultFor: z.array(z.enum(SIGNER_DOCUMENTS, 'Невідомий вид документа')).default([]),
};

const defaultsSigned = (
  data: { documents?: SignerDocument[]; defaultFor?: SignerDocument[] },
  ctx: z.RefinementCtx,
) => {
  if (data.documents && data.defaultFor?.some((kind) => !data.documents!.includes(kind))) {
    ctx.addIssue({
      code: 'custom',
      path: ['defaultFor'],
      message: 'За замовчуванням — лише для документів, які підписує',
    });
  }
};

export const createSignerSchema = z.object(fields).strict().superRefine(defaultsSigned);
/** Any of the fields, or the status; `documents` and `defaultFor` are sent together. */
export const updateSignerSchema = z
  .object({ ...fields, isActive: z.boolean() })
  .partial()
  .strict()
  .refine((data) => Object.keys(data).length > 0, 'Немає змін для збереження')
  .superRefine(defaultsSigned);

export type CreateSignerInput = z.input<typeof createSignerSchema>;
export type CreateSignerData = z.output<typeof createSignerSchema>;
export type UpdateSignerInput = z.input<typeof updateSignerSchema>;
export type UpdateSignerData = z.output<typeof updateSignerSchema>;

export const signerListQuerySchema = z.object({
  department: departmentField.optional(),
  document: z.enum(SIGNER_DOCUMENTS, 'Невідомий вид документа').optional(),
});

export type SignerDto = {
  id: string;
  department: Department;
  person: string | null;
  basis: string | null;
  position: string | null;
  name: string | null;
  city: string | null;
  documents: SignerDocument[];
  defaultFor: SignerDocument[];
  isActive: boolean;
};
