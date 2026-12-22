import {
  type ApplicationListQueryData,
  type ApplicationSort,
  AREA_TYPE_LABELS,
  GASIFICATION_TYPE_LABELS,
  codesByLabel,
  CONNECTION_TYPE_LABELS,
  OBJECT_CATEGORY_LABELS,
  OBJECT_TYPE_LABELS,
  parseRegNumberSearch,
  PRE_TU_STATUSES,
  type PreTuStatus,
  type RegNumberSearch,
  REGISTRY_STAGE_LABELS,
  SUBMISSION_METHOD_LABELS,
  type SortField,
} from '@tu-registry/shared';
import mongoose from 'mongoose';
import { fromIsoDate } from '../../utils/kyivDate';
import { tuPendingFilter } from '../processing/preTuStatus';

export const isPreTuStatus = (stage: string): stage is PreTuStatus =>
  (PRE_TU_STATUSES as readonly string[]).includes(stage);

/** User text is matched literally: "ТОВ (Приклад)" must not become a regex group. */
function escapeRegex(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Case-insensitive substring match. Trusted: built by us from validated, escaped input. */
function contains(text: string) {
  return mongoose.trusted({ $regex: escapeRegex(text), $options: 'i' });
}

/** The single search box looks in these fields (and at the number, when it reads as one). */
const QUICK_SEARCH_FIELDS = [
  'customer',
  'customerRepresentative',
  'accountNumber',
  'inventoryNumber',
  'settlement',
  'objectAddress',
  'comment',
  // Numbers of the responses and the valid technical conditions (stage 17.6).
  'processing.documentNumbers',
  // The customer and the address of the TU and the contracts, when they differ (2026-11-27).
  'processing.documentTexts',
] as const;

/** The search box read as a registration number, if it is one. */
export function searchedNumber(query: ApplicationListQueryData) {
  return query.q ? parseRegNumberSearch(query.q) : null;
}

/**
 * Conditions for a number search. "15т/26-8" names a department (`numberDepartment`, looked up
 * by the caller; null when no department has that code). For a user it must also be their own:
 * another department's number then simply finds nothing.
 */
function numberConditions(
  number: RegNumberSearch,
  numberDepartment: string | null | undefined,
  scope: string | undefined,
) {
  const conditions: Record<string, unknown> = { regSeq: number.seq };
  if (number.year !== undefined) conditions.regYear = number.year;
  if (number.departmentCode !== undefined) {
    conditions.department =
      !numberDepartment || (scope && scope !== numberDepartment)
        ? mongoose.trusted({ $in: [] })
        : numberDepartment;
  }
  return conditions;
}

/**
 * Translates a validated list query into a MongoDB filter. Values are already cast (ObjectId,
 * Date), so the same filter works in find() and in an aggregation, which does not cast.
 */
export function buildListFilter(query: ApplicationListQueryData, numberDepartment?: string | null) {
  const filter: Record<string, unknown> = {};
  if (query.department) filter.department = query.department;
  if (query.q) {
    const text = contains(query.q);
    const anyOf: Record<string, unknown>[] = QUICK_SEARCH_FIELDS.map((field) => ({
      [field]: text,
    }));
    // "15" is both number 15 and "вул. Шевченка, 15": either matches.
    const number = searchedNumber(query);
    if (number) anyOf.push(numberConditions(number, numberDepartment, query.department));
    filter.$or = anyOf;
  }
  if (query.objectType) filter.objectType = query.objectType;
  if (query.objectCategory) filter.objectCategory = query.objectCategory;
  if (query.areaType) filter.areaType = query.areaType;
  if (query.submissionMethod) filter.submissionMethod = query.submissionMethod;
  if (query.gasificationType) filter.gasificationType = query.gasificationType;
  if (query.stage === 'ANNULLED') filter.status = 'ANNULLED';
  // A status before the TU is counted now: the list service narrows these (2026-12-20).
  else if (query.stage && isPreTuStatus(query.stage)) Object.assign(filter, tuPendingFilter());
  else if (query.stage) {
    filter.status = 'ACTIVE';
    filter['processing.stage'] = query.stage;
  }
  if (query.engineer) {
    filter['processing.engineerIds'] = new mongoose.Types.ObjectId(query.engineer);
  }
  if (query.createdBy) filter.createdBy = new mongoose.Types.ObjectId(query.createdBy);
  if (query.assignee === 'none') filter.assignment = mongoose.trusted({ $exists: false });
  else if (query.assignee) {
    filter['assignment.engineerId'] = new mongoose.Types.ObjectId(query.assignee);
  }
  // Both ends inclusive: calendar dates are stored as midnight UTC.
  const period = (from?: string, to?: string) =>
    mongoose.trusted({
      ...(from && { $gte: fromIsoDate(from) }),
      ...(to && { $lte: fromIsoDate(to) }),
    });
  if (query.dateFrom || query.dateTo) filter.regDate = period(query.dateFrom, query.dateTo);
  // The registry's header filters (2026-12-13): an application without the value (no TU or no
  // response yet) is left out by a range.
  if (query.connectionType) filter['processing.connectionType'] = query.connectionType;
  if (query.gasFlowFrom !== undefined || query.gasFlowTo !== undefined) {
    filter['processing.gasFlow'] = mongoose.trusted({
      ...(query.gasFlowFrom !== undefined && { $gte: query.gasFlowFrom }),
      ...(query.gasFlowTo !== undefined && { $lte: query.gasFlowTo }),
    });
  }
  if (query.tuDateFrom || query.tuDateTo) {
    filter['processing.tuDate'] = period(query.tuDateFrom, query.tuDateTo);
  }
  if (query.responseDateFrom || query.responseDateTo) {
    filter['processing.lastResponseDate'] = period(query.responseDateFrom, query.responseDateTo);
  }
  return filter;
}

/** Ukrainian alphabetical order for text; the matching indexes are built with it too. */
export const UKRAINIAN = { locale: 'uk' } as const;

export type ListSort =
  /** Sorted by the database through an index. */
  | { kind: 'indexed'; sort: Record<string, 1 | -1>; collation?: typeof UKRAINIAN }
  /** Sorted by a computed key (an enum's name, the author's name) after filtering. */
  | { kind: 'computed'; field: ComputedSortField; dir: 1 | -1 };

/** Sorted after filtering, in the database's memory (no index): see §5.7 of ARCHITECTURE. */
export type ComputedSortField = Exclude<
  SortField,
  'regNumber' | 'regDate' | TextSortField | DateSortField
>;
type TextSortField = (typeof TEXT_SORT_FIELDS)[number];
type DateSortField = keyof typeof DATE_SORT_PATHS;

/** Dates of documents, sorted through indexes like the registration date. */
const DATE_SORT_PATHS = {
  lastResponseDate: 'processing.lastResponseDate',
  tuDate: 'processing.tuDate',
} as const;

const TEXT_SORT_FIELDS = [
  'customer',
  'settlement',
  'objectAddress',
  'customerRepresentative',
  'accountNumber',
] as const;

/** Equal values are always ordered by number, in the same direction, so pages are stable. */
export function listSort(sort: ApplicationSort): ListSort {
  const dir = sort.startsWith('-') ? -1 : 1;
  const field = sort.replace(/^-/, '') as SortField;
  const byNumber = { regYear: dir, regSeq: dir } as const;
  if (field === 'regNumber') return { kind: 'indexed', sort: byNumber };
  if (field === 'regDate') return { kind: 'indexed', sort: { regDate: dir, ...byNumber } };
  if (field in DATE_SORT_PATHS) {
    const path = DATE_SORT_PATHS[field as DateSortField];
    return { kind: 'indexed', sort: { [path]: dir, ...byNumber } };
  }
  if ((TEXT_SORT_FIELDS as readonly string[]).includes(field)) {
    return { kind: 'indexed', sort: { [field]: dir, ...byNumber }, collation: UKRAINIAN };
  }
  return { kind: 'computed', field: field as ComputedSortField, dir };
}

/** Enum codes in the alphabetical order of their names: the position is the sort key. */
export const CODES_BY_NAME = {
  objectType: codesByLabel(OBJECT_TYPE_LABELS),
  objectCategory: codesByLabel(OBJECT_CATEGORY_LABELS),
  areaType: codesByLabel(AREA_TYPE_LABELS),
  submissionMethod: codesByLabel(SUBMISSION_METHOD_LABELS),
  gasificationType: codesByLabel(GASIFICATION_TYPE_LABELS),
  connectionType: codesByLabel(CONNECTION_TYPE_LABELS),
  stage: codesByLabel(REGISTRY_STAGE_LABELS),
};
