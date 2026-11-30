import { z } from 'zod';

/**
 * Who signs the additional agreements for the operator (2026-11-27): each department has its
 * own; an agreement keeps a copy as it was signed, so a later change of the department's signer
 * or power of attorney does not rewrite old documents.
 */
export const SIGNER_FIELD_MAX = 300;

const text = z
  .preprocess(
    (value) =>
      value === undefined || (typeof value === 'string' && value.trim() === '') ? null : value,
    z.string().trim().max(SIGNER_FIELD_MAX, `Не більше ${SIGNER_FIELD_MAX} символів`).nullable(),
  )
  .default(null);

export const agreementSignerSchema = z
  .object({
    /** After «в особі»: «технічного директора Ладиги Максима Валентиновича». */
    person: text,
    /** After «що діє на підставі»: «довіреності №188 від «25» грудня 2025р.». */
    basis: text,
    /** Above the signature, line by line: «Технічний директор» / «АТ «Одесагаз»». */
    position: text,
    /** By the signature: «М.В. Ладига». */
    name: text,
    /** Where it is signed: «м. Одеса». */
    city: text,
  })
  .strict();

export type AgreementSignerInput = z.input<typeof agreementSignerSchema>;
export type AgreementSigner = z.output<typeof agreementSignerSchema>;

export const SIGNER_FIELDS = ['person', 'basis', 'position', 'name', 'city'] as const;

export const EMPTY_SIGNER: AgreementSigner = {
  person: null,
  basis: null,
  position: null,
  name: null,
  city: null,
};

/** Labels of the fields, in forms and in the history. */
export const SIGNER_LABELS: Record<(typeof SIGNER_FIELDS)[number], string> = {
  person: 'В особі (посада й ПІБ у родовому відмінку)',
  basis: 'Що діє на підставі',
  position: 'Посада під реквізитами',
  name: 'Підпис (ініціали, прізвище)',
  city: 'Місто укладання',
};
