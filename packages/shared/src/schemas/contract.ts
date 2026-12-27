import { z } from 'zod';
import { departmentField } from '../departments';
import { type ConnectionType, RESPONSIBLE_PARTIES, type ResponsibleParty } from '../enums';
import type { ScanDto } from '../scan';
import { oneLine } from './application';
import { deliveryEmailField } from './response';
import type { AgreementSigner } from './signer';
import { TU_ADDRESS_MAX } from './technicalConditions';

/**
 * «Договір» (agreed 2026-11-20): the connection contract made after the technical conditions.
 * The form starts from the valid TU (their date, customer and address) and the next number of
 * the chosen department; everything stays editable. An application may have several contracts:
 * one is cancelled and another made, or one more added beside it (then the number and the date
 * are entered by hand). Files: the contract as a Word document and the scan of the signed one.
 */
export const CONTRACT_NUMBER_MAX = 50;
export const CONTRACT_CUSTOMER_MAX = 300;
/** The TU's address is the contract's by default: the same limit (2026-12-05). */
export const CONTRACT_ADDRESS_MAX = TU_ADDRESS_MAX;
export const CONTRACT_REPRESENTATIVE_MAX = 300;
export const CONTRACT_COMMENT_MAX = 2000;
/** «В особі» and «що діє на підставі» of the customer (2026-12-16). */
export const CONTRACT_CUSTOMER_PERSON_MAX = 300;
/** The places of capacity, connection and metering, as the contract words them (2026-12-16). */
export const CONTRACT_LOCATION_MAX = 1000;

/**
 * The non-standard connection's contract (agreed 2026-12-16, its template «Договір не стандарт»):
 * who signs for the customer and on what basis, the places of capacity, connection and metering,
 * who develops the project and arranges the meter. Required for these types only; the other
 * contracts have none of them (null).
 */
export const NON_STANDARD_CONTRACT_FIELDS = [
  'customerPerson',
  'customerBasis',
  'capacityLocation',
  'connectionLocation',
  'meteringLocation',
  'projectDeveloper',
  'meterInstaller',
] as const;
export type NonStandardContractField = (typeof NON_STANDARD_CONTRACT_FIELDS)[number];

const NON_STANDARD_CONTRACT_MESSAGES: Record<NonStandardContractField, string> = {
  customerPerson: 'Вкажіть, в особі кого діє замовник',
  customerBasis: 'Вкажіть підставу для підписання',
  capacityLocation: 'Вкажіть місце забезпечення потужності',
  connectionLocation: 'Вкажіть точку приєднання обʼєкта',
  meteringLocation: 'Вкажіть прогнозовану точку вимірювання',
  projectDeveloper: 'Оберіть розробника проєкту',
  meterInstaller: 'Оберіть, хто облаштовує ВОГ',
};

/** «Нестандартне приєднання» or «Нестандартне (збільшення потужності)»: the contract of 2026-12-16. */
export const isNonStandardContract = (connectionType: ConnectionType | null | undefined) =>
  connectionType === 'NON_STANDARD' || connectionType === 'NON_STANDARD_CAPACITY';

/** The non-standard contract's fields left empty: [field, message]. */
export function missingContractTerms(
  connectionType: ConnectionType,
  data: Partial<Record<NonStandardContractField, unknown>>,
) {
  if (!isNonStandardContract(connectionType)) return [];
  return NON_STANDARD_CONTRACT_FIELDS.filter(
    (field) => data[field] === null || data[field] === undefined,
  ).map((field) => [field, NON_STANDARD_CONTRACT_MESSAGES[field]] as const);
}

/** The contract's files as they appear in the API path: the Word document, the signed scan. */
export const CONTRACT_FILE_KINDS = ['document', 'scan'] as const;
export type ContractFileKind = (typeof CONTRACT_FILE_KINDS)[number];

export const DOCX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/**
 * «125»: the department's own sequence (never reset by the year), without the department's code
 * (dropped 2026-11-26); a reconstruction contract ends in «-Р» («126-Р»), in the same sequence
 * (agreed 2026-11-20).
 */
export function formatContractNumber(sequence: number, reconstruction: boolean) {
  return `${sequence}${reconstruction ? '-Р' : ''}`;
}

const CONTRACT_NUMBER = /^(\d{1,9})(-Р)?$/;

/** The parts of a number in our format; null for a number written some other way. */
export function parseContractNumber(text: string) {
  const match = CONTRACT_NUMBER.exec(text.trim());
  if (!match) return null;
  return { sequence: Number(match[1]), reconstruction: match[2] !== undefined };
}

/** «Договір на нестандартне приєднання»: the contract's kind follows the TU's connection. */
export const CONTRACT_TITLES: Record<ConnectionType, string> = {
  STANDARD: 'Договір на стандартне приєднання',
  NON_STANDARD: 'Договір на нестандартне приєднання',
  NON_STANDARD_CAPACITY: 'Договір на нестандартне приєднання (збільшення потужності)',
  RECONSTRUCTION: 'Договір на реконструкцію',
};

const emptyToNull = (value: unknown) =>
  value === undefined || (typeof value === 'string' && value.trim() === '') ? null : value;
const requiredText = (label: string, max: number) =>
  z
    .string(`Вкажіть: ${label}`)
    .trim()
    .min(1, `Вкажіть: ${label}`)
    .max(max, `${label}: не більше ${max} символів`);
const optionalText = (label: string, max: number) =>
  z.preprocess(
    emptyToNull,
    z.string().trim().max(max, `${label}: не більше ${max} символів`).nullable(),
  );

/** A place of the contract: one line in the document. */
const optionalLocation = (label: string) =>
  z
    .preprocess(
      (value) => (typeof value === 'string' ? oneLine(value) : value),
      optionalText(label, CONTRACT_LOCATION_MAX),
    )
    .default(null);
/** «Замовник» or «Оператор ГРМ»; empty — not given. */
const partyField = z
  .preprocess(
    emptyToNull,
    z.enum(RESPONSIBLE_PARTIES, { error: 'Оберіть: замовник чи оператор ГРМ' }).nullable(),
  )
  .default(null);

/** Without `version` it adds a contract, with it changes the one the user saw. */
export const saveContractSchema = z
  .object({
    version: z.number('Відсутня версія документа').int().min(1).optional(),
    contractNumber: requiredText('№ договору', CONTRACT_NUMBER_MAX),
    contractDate: z.iso.date('Вкажіть дату договору'),
    department: departmentField,
    customer: requiredText('замовник', CONTRACT_CUSTOMER_MAX),
    address: requiredText('адреса обʼєкта', CONTRACT_ADDRESS_MAX).transform(oneLine),
    signedDate: z
      .preprocess(emptyToNull, z.iso.date('Вкажіть коректну дату').nullable())
      .default(null),
    representative: optionalText('представник замовника', CONTRACT_REPRESENTATIVE_MAX).default(
      null,
    ),
    comment: optionalText('коментар', CONTRACT_COMMENT_MAX).default(null),
    // The non-standard contract's (2026-12-16): required for it by `contractFormSchema` and the
    // server, which knows the type from the TU.
    customerPerson: optionalText('в особі', CONTRACT_CUSTOMER_PERSON_MAX).default(null),
    customerBasis: optionalText('підстава для підписання', CONTRACT_CUSTOMER_PERSON_MAX).default(
      null,
    ),
    capacityLocation: optionalLocation('місце забезпечення потужності'),
    connectionLocation: optionalLocation('точка приєднання обʼєкта'),
    meteringLocation: optionalLocation('прогнозована точка вимірювання'),
    projectDeveloper: partyField,
    meterInstaller: partyField,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.signedDate && data.signedDate < data.contractDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['signedDate'],
        message: 'Дата укладання не може бути раніше дати договору',
      });
    }
  });

/**
 * The form's schema for a contract of `connectionType`: a non-standard one asks for its own
 * fields too, shown with the rest at once (`when`).
 */
export function contractFormSchema(connectionType: ConnectionType) {
  let schema = saveContractSchema;
  for (const field of NON_STANDARD_CONTRACT_FIELDS) {
    schema = schema.refine(
      (data) => !missingContractTerms(connectionType, data).some(([name]) => name === field),
      {
        path: [field],
        message: NON_STANDARD_CONTRACT_MESSAGES[field],
        when: ({ value }) => typeof value === 'object' && value !== null,
      },
    );
  }
  return schema;
}

/**
 * «Передано замовнику на ознайомлення» (2026-12-27): when the contract, with the invoice for the
 * TU, reached the customer — to an email of the application, or in person (null). `handover: null`
 * takes the mark away.
 */
export const markHandoverSchema = z
  .object({
    version: z.number('Відсутня версія документа').int().min(1),
    handover: z
      .object({
        date: z.iso.date('Вкажіть дату передачі'),
        email: deliveryEmailField.nullable(),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type MarkHandoverInput = z.output<typeof markHandoverSchema>;

export type SaveContractInput = z.input<typeof saveContractSchema>;
export type SaveContractData = z.output<typeof saveContractSchema>;

/**
 * What the new contract's form starts with. The number and the date are null when the
 * application already has a valid contract: another one is numbered and dated by hand.
 */
export type ContractDraftDto = {
  connectionType: ConnectionType;
  contractNumber: string | null;
  contractDate: string | null;
  department: string;
  customer: string;
  address: string;
  /** A non-standard contract's: from the valid TU; null for the other types. */
  projectDeveloper: ResponsibleParty | null;
  meterInstaller: ResponsibleParty | null;
};

type Person = { id: string; fullName: string };

export type ContractDto = {
  id: string;
  applicationId: string;
  /** The TU it was made after: their number and date go into the Word document. */
  technicalConditionsId: string;
  /** From the TU it was made after: the kind of the contract. */
  connectionType: ConnectionType;
  contractNumber: string;
  contractDate: string;
  department: string;
  customer: string;
  address: string;
  signedDate: string | null;
  representative: string | null;
  comment: string | null;
  /** A non-standard contract's (2026-12-16); null for the other types. */
  customerPerson: string | null;
  customerBasis: string | null;
  capacityLocation: string | null;
  connectionLocation: string | null;
  meteringLocation: string | null;
  projectDeveloper: ResponsibleParty | null;
  meterInstaller: ResponsibleParty | null;
  /**
   * Who signs a non-standard contract for the operator: a copy of the department's signer as it
   * was when the contract was saved (the register's default for additional agreements: one
   * signer for all the department's contracts, 2026-12-16); null for the other types.
   */
  signer: AgreementSigner | null;
  /** The contract as a Word document. */
  document: ScanDto | null;
  /** The scan of the signed contract. */
  scan: ScanDto | null;
  cancellation: { reason: string; at: string; by: Person } | null;
  createdBy: Person;
  createdAt: string;
  version: number;
};
