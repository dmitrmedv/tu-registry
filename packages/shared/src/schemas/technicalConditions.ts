import { z } from 'zod';
import {
  CONNECTION_POINTS,
  CONNECTION_TYPES,
  type ConnectionPoint,
  type ConnectionType,
  GAS_PRESSURES,
  type GasPressure,
  RESPONSIBLE_PARTIES,
  type ResponsibleParty,
} from '../enums';
import type { ScanDto } from '../scan';
import { PRICE_ITEM_REF, type TuPriceDto } from './priceProtocol';
import { ADDRESS_MAX, COMMENT_MAX, oneLine, SETTLEMENT_MAX } from './application';
import { overdueReasonField, type PreviousScanDto } from './response';
import type { TuPaymentDto } from './tuPayment';

/**
 * Technical conditions prepared for an application (stage 17.4). One valid set per
 * application: new ones only after the previous are cancelled. Cancelled, never deleted.
 */
export const TU_NUMBER_MAX = 50;
export const GAS_FLOW_MAX = 100_000;
/** The same limits as the application's customer and «населений пункт, адреса». */
export const TU_CUSTOMER_MAX = 300;
export const TU_ADDRESS_MAX = SETTLEMENT_MAX + 2 + ADDRESS_MAX;
/** «Назва», «Функціональне призначення» of the object, as written in the conditions (2026-12-16). */
export const TU_OBJECT_TEXT_MAX = 1000;

/** «м. Одеса» + «вул. Лесі Українки, 34» → «м. Одеса, вул. Лесі Українки, 34». */
export const fullAddress = (settlement: string | null, objectAddress: string) =>
  [settlement, objectAddress].filter(Boolean).join(', ');

/** A blank field (an empty text, the «Не вказано» choice) is no value. */
const blankToNull = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? null : value;

/**
 * Number and date (2026-12-19): optional — the engineer makes the conditions when the
 * application comes; they are numbered and dated once another engineer has agreed them. Until
 * dated they are not prepared: the TU's term runs on. Blank — not given (null).
 */
const tuNumberField = z.preprocess(
  blankToNull,
  z
    .string('Вкажіть номер ТУ')
    .trim()
    // A whole number from 1, numbered anew each year in each department (2026-12-19).
    .regex(/^0*[1-9]\d{0,8}$/, 'Номер ТУ — ціле число від 1')
    .transform((value) => String(Number(value)))
    .nullish(),
);
const preparedDateField = z.preprocess(blankToNull, z.iso.date('Вкажіть коректну дату').nullish());
const engineerField = z.string('Оберіть інженера').regex(/^[a-f\d]{24}$/i, 'Оберіть інженера');
const versionField = z.number('Відсутня версія документа').int().min(1);
const textField = (label: string, max: number) =>
  z
    .string(`Вкажіть: ${label}`)
    .trim()
    .min(1, `Вкажіть: ${label}`)
    .max(max, `${label}: не більше ${max} символів`);

/** «Замовник» or «Оператор ГРМ»; empty — not given. */
const partyField = () =>
  z.preprocess(
    blankToNull,
    z.enum(RESPONSIBLE_PARTIES, { error: 'Оберіть: замовник чи оператор ГРМ' }).nullish(),
  );

/**
 * m³/h with up to three decimals; the form sends "2,5", an API client 2.5. Null — not given
 * (only for a reconstruction, see `requireConnectionDetails`).
 */
const gasFlowField = z.preprocess(
  (value) =>
    typeof value === 'string' && value.trim() !== ''
      ? Number(value.trim().replace(',', '.'))
      : blankToNull(value),
  z
    .number('Вкажіть потужність числом')
    .positive('Потужність має бути більшою за нуль')
    .max(GAS_FLOW_MAX, `Потужність: не більше ${GAS_FLOW_MAX.toLocaleString('uk-UA')} м³/год`)
    .refine(
      (value) => Math.abs(value * 1000 - Math.round(value * 1000)) < 1e-6,
      'Не більше трьох знаків після коми',
    )
    .nullish(),
);

/** The connection type for which gas flow, pressure and point may stay empty (2026-11-26). */
export const RECONSTRUCTION_CONNECTION_TYPE = 'RECONSTRUCTION' satisfies ConnectionType;

/** Gas flow, pressure and point a set of conditions of `connectionType` must have. */
export const connectionDetailsRequired = (connectionType: ConnectionType | null | undefined) =>
  connectionType !== RECONSTRUCTION_CONNECTION_TYPE;

const CONNECTION_DETAILS = [
  ['gasFlow', 'Вкажіть потужність'],
  ['gasPressure', 'Оберіть тиск газу'],
  ['connectionPoint', 'Оберіть точку приєднання'],
] as const;

type ConnectionDetails = {
  connectionType?: ConnectionType | null;
  gasFlow?: number | null;
  gasPressure?: GasPressure | null;
  connectionPoint?: ConnectionPoint | null;
};

/** The details missing for the connection type: [field, message] (none for a reconstruction). */
export function missingConnectionDetails(data: ConnectionDetails) {
  // No type yet: asked for, as for most types.
  if (!connectionDetailsRequired(data.connectionType)) return [];
  return CONNECTION_DETAILS.filter(([field]) => data[field] === null || data[field] === undefined);
}

/**
 * Gas flow, pressure and point: required, except for a reconstruction. Checked even when other
 * fields are wrong (`when`), so the form shows every message at once.
 */
function requireConnectionDetails<T extends z.ZodType<ConnectionDetails>>(schema: T): T {
  let checked = schema;
  for (const [field, message] of CONNECTION_DETAILS) {
    checked = checked.refine(
      (data) => !missingConnectionDetails(data).some(([missing]) => missing === field),
      {
        path: [field],
        message,
        // Whatever else is wrong, as long as there is an object to look at.
        when: ({ value }) => typeof value === 'object' && value !== null,
      },
    );
  }
  return checked;
}

const fields = {
  tuNumber: tuNumberField,
  preparedDate: preparedDateField,
  engineer: engineerField,
  gasFlow: gasFlowField,
  connectionType: z.enum(CONNECTION_TYPES, 'Оберіть тип приєднання'),
  gasPressure: z.preprocess(blankToNull, z.enum(GAS_PRESSURES, 'Оберіть тиск газу').nullish()),
  connectionPoint: z.preprocess(
    blankToNull,
    z.enum(CONNECTION_POINTS, 'Оберіть точку приєднання').nullish(),
  ),
  // As written in the conditions; may differ from the application's (stage 19).
  customer: textField('замовник за ТУ', TU_CUSTOMER_MAX),
  address: textField('адреса', TU_ADDRESS_MAX).transform(oneLine),
  // The object's name and functional purpose by the conditions (Figma 2026-12-16, 211:1937):
  // required in new sets and in a set changed; null in older ones.
  objectName: textField('назва', TU_OBJECT_TEXT_MAX).transform(oneLine),
  functionalPurpose: textField('функціональне призначення', TU_OBJECT_TEXT_MAX).transform(oneLine),
  // Where the capacity is provided, the object's connection point and the forecast metering
  // point, as written in the conditions (2026-12-19): required like the name; null in older sets.
  capacityLocation: textField('місце забезпечення потужності', TU_OBJECT_TEXT_MAX).transform(
    oneLine,
  ),
  objectConnectionPoint: textField('точка приєднання обʼєкта', TU_OBJECT_TEXT_MAX).transform(
    oneLine,
  ),
  meteringPoint: textField('прогнозована точка вимірювання', TU_OBJECT_TEXT_MAX).transform(oneLine),
  // Who develops the project and who sets up the meter, as in the conditions (2026-12-12): the
  // application's by default; null in older sets.
  projectDeveloper: partyField(),
  meterInstaller: partyField(),
  comment: z.preprocess(
    blankToNull,
    z.string().trim().max(COMMENT_MAX, `Коментар: не більше ${COMMENT_MAX} символів`).nullish(),
  ),
  // Why the set is dated after its term (2026-12-19).
  overdueReason: overdueReasonField,
};

/**
 * «Вартість ТУ» (2026-12-21): the item of the price protocol in force on the set's date, as
 * «<protocol id>:<row id>», chosen in its own window on the TU tab.
 */
export const setTuPriceSchema = z
  .object({
    version: versionField,
    priceItem: z
      .string('Оберіть пункт протоколу цін')
      .regex(PRICE_ITEM_REF, 'Оберіть пункт протоколу цін'),
  })
  .strict();
export type SetTuPriceInput = z.input<typeof setTuPriceSchema>;
export type SetTuPriceData = z.output<typeof setTuPriceSchema>;

/**
 * Without the customer, the address or who does what the server takes the application's (older
 * clients). The engineer is the application's executor (2026-12-19): `engineer` only counts for
 * an application nobody is assigned to (older clients).
 */
/**
 * Number and date come together (2026-12-19): «Реєстрація ТУ» gives both, or both are typed;
 * the number is unique in its department within the date's year.
 */
type Numbering = { tuNumber?: string | null; preparedDate?: string | null };
export function numberingProblem(data: Numbering): ['tuNumber' | 'preparedDate', string] | null {
  if (data.tuNumber && !data.preparedDate)
    return ['preparedDate', 'Вкажіть дату ТУ разом із номером'];
  if (data.preparedDate && !data.tuNumber) return ['tuNumber', 'Вкажіть номер ТУ разом із датою'];
  return null;
}
function requireNumberWithDate<T extends z.ZodType<Numbering>>(
  schema: T,
  fields: readonly ('tuNumber' | 'preparedDate')[] = ['tuNumber', 'preparedDate'],
): T {
  let checked = schema;
  for (const field of fields) {
    checked = checked.refine((data) => numberingProblem(data)?.[0] !== field, {
      path: [field],
      message:
        field === 'tuNumber'
          ? 'Вкажіть номер ТУ разом із датою'
          : 'Вкажіть дату ТУ разом із номером',
      when: ({ value }) => typeof value === 'object' && value !== null,
    });
  }
  return checked;
}

/** «Реєстрація ТУ»: the next number in the date's year (2026-12-19). */
export const nextTuNumberQuerySchema = z.object({ date: z.iso.date('Вкажіть коректну дату') });
export type NextTuNumberDto = { tuNumber: string };

export const createTechnicalConditionsSchema = requireNumberWithDate(
  requireConnectionDetails(
    z
      .object(fields)
      .partial({
        engineer: true,
        customer: true,
        address: true,
        projectDeveloper: true,
        meterInstaller: true,
      })
      .strict(),
  ),
);

/**
 * The form: always with the customer and the address, filled in from the application; no
 * engineer — the application's executor is — and no comment (2026-12-19).
 */
export const technicalConditionsFormSchema = requireNumberWithDate(
  requireConnectionDetails(z.object(fields).omit({ engineer: true, comment: true }).strict()),
  // The date is today by default (2026-12-19): without a number it is not sent.
  ['preparedDate'],
);

/**
 * Only what changes: whether gas flow, pressure and point may be empty depends on the stored
 * connection type too, so the server checks it on the whole set.
 */
export const updateTechnicalConditionsSchema = z
  .object({ version: versionField, ...fields })
  .partial({
    tuNumber: true,
    preparedDate: true,
    engineer: true,
    gasFlow: true,
    connectionType: true,
    gasPressure: true,
    connectionPoint: true,
    customer: true,
    address: true,
    objectName: true,
    functionalPurpose: true,
    capacityLocation: true,
    objectConnectionPoint: true,
    meteringPoint: true,
    projectDeveloper: true,
    meterInstaller: true,
    comment: true,
    overdueReason: true,
  })
  .strict()
  .refine(
    (data) => Object.keys(data).some((key) => key !== 'version'),
    'Немає змін для збереження',
  );

export type CreateTechnicalConditionsInput = z.input<typeof createTechnicalConditionsSchema>;
export type CreateTechnicalConditionsData = z.output<typeof createTechnicalConditionsSchema>;
export type UpdateTechnicalConditionsInput = z.input<typeof updateTechnicalConditionsSchema>;
export type UpdateTechnicalConditionsData = z.output<typeof updateTechnicalConditionsSchema>;

type Person = { id: string; fullName: string };

export type TechnicalConditionsDto = {
  id: string;
  applicationId: string;
  /** Null until the conditions are agreed and registered (2026-12-19). */
  tuNumber: string | null;
  /** Null until then too: not prepared yet, the TU's term runs on. */
  preparedDate: string | null;
  engineer: Person;
  /** Null — not given (a reconstruction, 2026-11-26); so are the pressure and the point. */
  gasFlow: number | null;
  connectionType: ConnectionType;
  gasPressure: GasPressure | null;
  connectionPoint: ConnectionPoint | null;
  customer: string;
  address: string;
  /** Null in sets entered before 2026-12-16. */
  objectName: string | null;
  functionalPurpose: string | null;
  /** Null in sets entered before 2026-12-19. */
  capacityLocation: string | null;
  objectConnectionPoint: string | null;
  meteringPoint: string | null;
  /** Null in sets entered before 2026-12-12. */
  projectDeveloper: ResponsibleParty | null;
  meterInstaller: ResponsibleParty | null;
  comment: string | null;
  /** The work and its price from the price protocol (2026-12-21); null in older sets. */
  price: TuPriceDto | null;
  /** Working days from the registration date (not counted) to the preparation date. */
  workingDays: number | null;
  /** Why it was prepared after its term (2026-12-19). */
  overdueReason: string | null;
  scan: ScanDto | null;
  /** The conditions as a Word document (.docx, 2026-12-19); null in older sets. */
  document: ScanDto | null;
  previousScans: PreviousScanDto[];
  cancellation: { reason: string; at: string; by: Person } | null;
  /** «Оплата за технічні умови», once the invoice is entered. */
  payment: TuPaymentDto | null;
  createdBy: Person;
  createdAt: string;
  version: number;
};
