import { z } from 'zod';

/**
 * The register of subcontractors (agreed 2026-12-01): the companies the subcontracts are made
 * with, their details for the Word document. Changed by an admin only; deactivated, never
 * deleted — a subcontract keeps a copy of the details it was made with.
 */
export const SUBCONTRACTOR_NAME_MAX = 200;
export const SUBCONTRACTOR_TEXT_MAX = 300;

const blankToNull = (value: unknown) =>
  value === undefined || (typeof value === 'string' && value.trim() === '') ? null : value;
const required = (label: string, max: number) =>
  z
    .string(`Вкажіть ${label}`)
    .trim()
    .min(1, `Вкажіть ${label}`)
    .max(max, `${label.charAt(0).toUpperCase() + label.slice(1)}: не більше ${max} символів`);
const optional = (label: string, max: number) =>
  z.preprocess(blankToNull, required(label, max).nullable()).default(null);

const fields = {
  name: required('назву', SUBCONTRACTOR_NAME_MAX),
  /** Not a VAT payer: the subcontract's sum is «з урахуванням єдиного податку». */
  vatPayer: z.boolean('Вкажіть, чи є платником ПДВ'),
  /** «Хаджиоглов І.Л.»: under the signature. */
  director: required('ПІБ директора', 150),
  /** «Хаджиоглова І.Л.»: «в особі директора …». */
  directorGenitive: required('ПІБ директора в родовому відмінку', 150),
  address: optional('юридичну адресу', SUBCONTRACTOR_TEXT_MAX),
  iban: optional('IBAN', 64),
  bank: optional('банк', SUBCONTRACTOR_NAME_MAX),
  mfo: optional('МФО', 20),
  edrpou: optional('код ЄДРПОУ', 20),
};

export const createSubcontractorSchema = z.object(fields).strict();
/** Any of the details, or the status. */
export const updateSubcontractorSchema = z
  .object({ ...fields, isActive: z.boolean() })
  .partial()
  .strict()
  .refine((data) => Object.keys(data).length > 0, 'Немає змін для збереження');

export type CreateSubcontractorInput = z.input<typeof createSubcontractorSchema>;
export type CreateSubcontractorData = z.output<typeof createSubcontractorSchema>;
export type UpdateSubcontractorInput = z.input<typeof updateSubcontractorSchema>;
export type UpdateSubcontractorData = z.output<typeof updateSubcontractorSchema>;

/** The details a subcontract is made with: kept as they were (2026-12-01). */
export type SubcontractorDetails = {
  name: string;
  vatPayer: boolean;
  director: string;
  directorGenitive: string;
  address: string | null;
  iban: string | null;
  bank: string | null;
  mfo: string | null;
  edrpou: string | null;
};

export type SubcontractorDto = SubcontractorDetails & { id: string; isActive: boolean };

export const SUBCONTRACTOR_FIELDS = [
  'name',
  'vatPayer',
  'director',
  'directorGenitive',
  'address',
  'iban',
  'bank',
  'mfo',
  'edrpou',
] as const satisfies readonly (keyof SubcontractorDetails)[];
