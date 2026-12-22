import { z } from 'zod';

/**
 * The supplier's details on the bills the registry makes (agreed 2026-12-20): the operator's
 * name, account and codes, one record for the whole company, changed by an admin only. A bill
 * keeps a copy of them as they were when it was made.
 */
export const SUPPLIER_NAME_MAX = 140;
export const SUPPLIER_TEXT_MAX = 300;

/** «UA» and 27 digits, the check digits by ISO 13616 (mod 97). Spaces are ignored. */
export function isValidUaIban(value: string) {
  const iban = value.replace(/\s/g, '').toUpperCase();
  if (!/^UA\d{27}$/.test(iban)) return false;
  const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (letter) =>
    String(letter.charCodeAt(0) - 55),
  );
  let rest = 0;
  for (const digit of digits) rest = (rest * 10 + Number(digit)) % 97;
  return rest === 1;
}

const text = (label: string, max: number) =>
  z
    .string(`Вкажіть ${label}`)
    .trim()
    .min(1, `Вкажіть ${label}`)
    .max(max, `${label.charAt(0).toUpperCase() + label.slice(1)}: не більше ${max} символів`);

export const supplierSchema = z
  .object({
    /** «АКЦІОНЕРНЕ ТОВАРИСТВО "ОДЕСАГАЗ"»: the recipient of the payment, in the QR code too. */
    name: text('назву', SUPPLIER_NAME_MAX),
    iban: z
      .string('Вкажіть IBAN')
      .transform((value) => value.replace(/\s/g, '').toUpperCase())
      .refine(isValidUaIban, 'IBAN: «UA» і 27 цифр із правильною контрольною сумою'),
    bank: text('банк', SUPPLIER_NAME_MAX),
    edrpou: z
      .string('Вкажіть код ЄДРПОУ')
      .trim()
      .regex(/^\d{8}$/, 'Код ЄДРПОУ: 8 цифр'),
    /** The VAT payer's individual tax number. */
    taxNumber: z
      .string('Вкажіть ІПН')
      .trim()
      .regex(/^\d{10,12}$/, 'ІПН: від 10 до 12 цифр'),
    address: text('юридичну адресу', SUPPLIER_TEXT_MAX),
  })
  .strict();

export const updateSupplierSchema = supplierSchema
  .extend({ version: z.number('Відсутня версія').int().min(0) })
  .strict();

export type SupplierInput = z.input<typeof supplierSchema>;
export type SupplierDetails = z.output<typeof supplierSchema>;
export type UpdateSupplierInput = z.input<typeof updateSupplierSchema>;
export type UpdateSupplierData = z.output<typeof updateSupplierSchema>;

/** Null details — not entered yet: bills cannot be made until an admin enters them. */
export type SupplierDto = {
  details: SupplierDetails | null;
  /** 0 — never saved. */
  version: number;
  updatedAt: string | null;
};

export const SUPPLIER_FIELDS = ['name', 'iban', 'bank', 'edrpou', 'taxNumber', 'address'] as const;
