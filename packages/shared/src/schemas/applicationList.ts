import { z } from 'zod';
import {
  AREA_TYPES,
  CONNECTION_TYPES,
  type ConnectionType,
  GASIFICATION_TYPES,
  OBJECT_CATEGORIES,
  OBJECT_TYPES,
  SUBMISSION_METHODS,
  REGISTRY_STAGES,
  type RegistryStage,
} from '../enums';
import { departmentField } from '../departments';
import type { ApplicationDto } from './application';

/** Every registry column can be sorted; "-field" is descending. */
export const SORT_FIELDS = [
  'regNumber',
  'regDate',
  'department',
  'customer',
  'settlement',
  'areaType',
  'submissionMethod',
  'gasificationType',
  'objectAddress',
  'objectType',
  'objectCategory',
  'customerRepresentative',
  'accountNumber',
  'createdBy',
  // Stage 17.6: the processing summary.
  'stage',
  'lastResponseDate',
  'lastResponseNumber',
  'tuDate',
  'tuNumber',
  // The last contract not cancelled (2026-11-22).
  'contractNumber',
  'gasFlow',
  'connectionType',
  'engineer',
  // Who prepares the TU and the response (2026-12-19).
  'assignee',
] as const;
export type SortField = (typeof SORT_FIELDS)[number];
export const APPLICATION_SORTS = SORT_FIELDS.flatMap((field) => [field, `-${field}`] as const);
export type ApplicationSort = SortField | `-${SortField}`;

export const PAGE_SIZES = [20, 50, 100] as const;

/** The registry's «Стан» filter: as the column shows it (2026-12-20). */
export const STAGE_FILTERS = REGISTRY_STAGES;
export type StageFilter = RegistryStage;

const objectId = (message: string) => z.string().regex(/^[a-f\d]{24}$/i, message);

/** Query strings arrive as "" for empty inputs; treat that as "not set". */
const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);

const isoDate = z.preprocess(emptyToUndefined, z.iso.date('Некоректна дата').optional());

/** «Потужність від / до», m³/h: "2,5" from the URL is 2.5. */
const gasFlowBound = z.preprocess(
  (value) =>
    typeof value === 'string' && value.trim() !== ''
      ? Number(value.trim().replace(',', '.'))
      : emptyToUndefined(value),
  z.number('Вкажіть потужність числом').min(0, 'Потужність не може бути відʼємною').optional(),
);

/** Both ends set and the end before the start: the error goes on the end. */
const inOrder = <K extends string>(
  from: K,
  to: K,
  message: string,
): [(q: Partial<Record<K, string | number>>) => boolean, { path: string[]; message: string }] => [
  (q) => q[from] === undefined || q[to] === undefined || q[from] <= q[to],
  { path: [to], message },
];

const searchText = z.preprocess(
  emptyToUndefined,
  z.string().trim().max(200, 'Не більше 200 символів').optional(),
);

export const applicationListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(10).max(100).default(20),
    sort: z.preprocess(emptyToUndefined, z.enum(APPLICATION_SORTS).default('-regDate')),
    /**
     * One search box: a substring of the customer, representative, settlement, address or
     * comment, or a registration number (see parseRegNumberSearch).
     */
    q: searchText,
    /** Admins choose; for users the server always uses their own department. */
    department: z.preprocess(emptyToUndefined, departmentField.optional()),
    objectType: z.preprocess(emptyToUndefined, z.enum(OBJECT_TYPES).optional()),
    objectCategory: z.preprocess(emptyToUndefined, z.enum(OBJECT_CATEGORIES).optional()),
    areaType: z.preprocess(emptyToUndefined, z.enum(AREA_TYPES).optional()),
    submissionMethod: z.preprocess(emptyToUndefined, z.enum(SUBMISSION_METHODS).optional()),
    gasificationType: z.preprocess(emptyToUndefined, z.enum(GASIFICATION_TYPES).optional()),
    stage: z.preprocess(emptyToUndefined, z.enum(STAGE_FILTERS).optional()),
    createdBy: z.preprocess(emptyToUndefined, objectId('Некоректний користувач').optional()),
    /** An engineer named in any document in force (a response or the valid TU). */
    engineer: z.preprocess(emptyToUndefined, objectId('Некоректний інженер').optional()),
    /** The assigned engineer, or `none` for the unassigned (2026-12-19). */
    assignee: z.preprocess(
      emptyToUndefined,
      z.union([z.literal('none'), objectId('Некоректний інженер')]).optional(),
    ),
    dateFrom: isoDate,
    dateTo: isoDate,
    // Header filters of the registry's columns (2026-12-13): the valid TU's connection type,
    // gas flow and date, and the last response's date — the processing summary's fields.
    connectionType: z.preprocess(emptyToUndefined, z.enum(CONNECTION_TYPES).optional()),
    gasFlowFrom: gasFlowBound,
    gasFlowTo: gasFlowBound,
    tuDateFrom: isoDate,
    tuDateTo: isoDate,
    responseDateFrom: isoDate,
    responseDateTo: isoDate,
  })
  .refine(...inOrder('dateFrom', 'dateTo', 'Кінець періоду раніше за початок'))
  .refine(...inOrder('tuDateFrom', 'tuDateTo', 'Кінець періоду раніше за початок'))
  .refine(...inOrder('responseDateFrom', 'responseDateTo', 'Кінець періоду раніше за початок'))
  .refine(...inOrder('gasFlowFrom', 'gasFlowTo', '«До» менше за «від»'));

export type ApplicationListQuery = z.input<typeof applicationListQuerySchema>;
export type ApplicationListQueryData = z.output<typeof applicationListQuerySchema>;

/** A registry row: the application without contact details. */
export type ApplicationListItemDto = Pick<
  ApplicationDto,
  | 'id'
  | 'regNumber'
  | 'regYear'
  | 'regSeq'
  | 'regDate'
  | 'department'
  | 'customer'
  | 'customerRepresentative'
  | 'accountNumber'
  | 'settlement'
  | 'objectAddress'
  | 'areaType'
  | 'submissionMethod'
  | 'gasificationType'
  | 'objectType'
  | 'objectCategory'
  | 'objectCategoryOther'
  | 'registrationMode'
  | 'status'
  | 'createdBy'
> & {
  /** As the registry shows it: annulled, the ВТВ's status before the TU, else the stage. */
  stage: RegistryStage;
  // From the processing summary (stage 17.5); null while there is no such document.
  lastResponseDate: string | null;
  lastResponseNumber: string | null;
  tuDate: string | null;
  tuNumber: string | null;
  contractNumber: string | null;
  gasFlow: number | null;
  connectionType: ConnectionType | null;
  engineerName: string | null;
  /** The engineer assigned to prepare the TU and the response (2026-12-19). */
  assigneeName: string | null;
};

export type PageMeta = { page: number; limit: number; total: number; totalPages: number };
export type Paginated<T> = { data: T[]; meta: PageMeta };

/** For the "registered by" filter; includes deactivated users, whose applications remain. */
export type UserOptionDto = { id: string; fullName: string; isActive: boolean };
