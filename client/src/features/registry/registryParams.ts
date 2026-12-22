import {
  APPLICATION_SORTS,
  type ApplicationListQuery,
  type ApplicationSort,
  AREA_TYPES,
  type AreaType,
  SUBMISSION_METHODS,
  type SubmissionMethod,
  CONNECTION_TYPES,
  type ConnectionType,
  DEFAULT_DEPARTMENT,
  DEPARTMENT_ID_PATTERN,
  type Department,
  GASIFICATION_TYPES,
  type GasificationType,
  OBJECT_CATEGORIES,
  OBJECT_TYPES,
  type ObjectCategory,
  type ObjectType,
  PAGE_SIZES,
  type Role,
  seesAllDepartments,
  STAGE_FILTERS,
  type StageFilter,
} from '@tu-registry/shared';

/** Registry state as it lives in the URL (?customer=…&type=…&page=2). */
export type RegistryParams = {
  page: number;
  limit: number;
  sort: ApplicationSort;
  /** The single search box: text in the main fields or a registration number. */
  q: string;
  type: ObjectType | '';
  category: ObjectCategory | '';
  area: AreaType | '';
  submission: SubmissionMethod | '';
  gas: GasificationType | '';
  /** «Стан»: a processing stage of an active application, or annulled. */
  stage: StageFilter | '';
  /** An engineer named in any document in force. */
  engineer: string;
  /** The assigned engineer's id, or "none" for the unassigned (2026-12-19). */
  assignee: string;
  /** "all" (default), "mine", or a user id. */
  user: string;
  /** Admins only (users always get their own): a department or "all"; Одеське by default. */
  department: Department | 'all';
  from: string;
  to: string;
  // Filters in the column headers (2026-12-13): the valid TU's connection type, gas flow
  // (m³/h, as typed: "2,5") and date, and the last response's date.
  connection: ConnectionType | '';
  flowFrom: string;
  flowTo: string;
  tuFrom: string;
  tuTo: string;
  responseFrom: string;
  responseTo: string;
};

export const DEFAULT_PARAMS: RegistryParams = {
  page: 1,
  limit: 20,
  sort: '-regDate',
  q: '',
  type: '',
  category: '',
  area: '',
  submission: '',
  gas: '',
  stage: '',
  engineer: '',
  assignee: '',
  user: 'all',
  department: DEFAULT_DEPARTMENT,
  from: '',
  to: '',
  connection: '',
  flowFrom: '',
  flowTo: '',
  tuFrom: '',
  tuTo: '',
  responseFrom: '',
  responseTo: '',
};

const FILTER_KEYS = [
  'q',
  'type',
  'category',
  'area',
  'submission',
  'gas',
  'stage',
  'engineer',
  'assignee',
  'from',
  'to',
  'connection',
  'flowFrom',
  'flowTo',
  'tuFrom',
  'tuTo',
  'responseFrom',
  'responseTo',
] as const;
const OBJECT_ID = /^[a-f\d]{24}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A gas flow bound: digits, then a comma or a dot and more digits. */
const FLOW = /^\d+([.,]\d+)?$/;

/** Reads the URL defensively: anything malformed falls back to the default. */
export function readParams(search: URLSearchParams): RegistryParams {
  const text = (key: string) => search.get(key)?.trim() ?? '';
  const page = Number(search.get('page'));
  const limit = Number(search.get('limit'));
  const sort = search.get('sort') as ApplicationSort;
  const type = search.get('type') as ObjectType;
  const category = search.get('category') as ObjectCategory;
  const area = search.get('area') as AreaType;
  const submission = search.get('submission') as SubmissionMethod;
  const gas = search.get('gas') as GasificationType;
  const connection = search.get('connection') as ConnectionType;
  // Links from before stage 17.6 carry ?status=ANNULLED: the same as «Стан: Анульована».
  const stage = (search.get('stage') ??
    (search.get('status') === 'ANNULLED' ? 'ANNULLED' : '')) as StageFilter;
  const user = text('user');
  const department = text('department') as Department | 'all';
  const date = (key: string) => (ISO_DATE.test(text(key)) ? text(key) : '');
  const flow = (key: string) => (FLOW.test(text(key)) ? text(key) : '');
  return {
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    limit: (PAGE_SIZES as readonly number[]).includes(limit) ? limit : DEFAULT_PARAMS.limit,
    sort: APPLICATION_SORTS.includes(sort) ? sort : DEFAULT_PARAMS.sort,
    q: text('q'),
    type: OBJECT_TYPES.includes(type) ? type : '',
    category: OBJECT_CATEGORIES.includes(category) ? category : '',
    area: AREA_TYPES.includes(area) ? area : '',
    submission: SUBMISSION_METHODS.includes(submission) ? submission : '',
    gas: GASIFICATION_TYPES.includes(gas) ? gas : '',
    stage: STAGE_FILTERS.includes(stage) ? stage : '',
    engineer: OBJECT_ID.test(text('engineer')) ? text('engineer') : '',
    assignee:
      text('assignee') === 'none' || OBJECT_ID.test(text('assignee')) ? text('assignee') : '',
    user: user === 'mine' || OBJECT_ID.test(user) ? user : 'all',
    department:
      department === 'all' || DEPARTMENT_ID_PATTERN.test(department)
        ? department
        : DEFAULT_DEPARTMENT,
    from: date('from'),
    to: date('to'),
    connection: CONNECTION_TYPES.includes(connection) ? connection : '',
    flowFrom: flow('flowFrom'),
    flowTo: flow('flowTo'),
    tuFrom: date('tuFrom'),
    tuTo: date('tuTo'),
    responseFrom: date('responseFrom'),
    responseTo: date('responseTo'),
  };
}

/** Writes only non-default values, so URLs stay short and readable. */
export function writeParams(params: RegistryParams) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params) as [keyof RegistryParams, string | number][]) {
    if (value !== DEFAULT_PARAMS[key] && value !== '') search.set(key, String(value));
  }
  return search;
}

export function countActiveFilters(params: RegistryParams) {
  const department = params.department !== DEFAULT_DEPARTMENT ? 1 : 0;
  return (
    FILTER_KEYS.filter((key) => params[key] !== '').length +
    (params.user !== 'all' ? 1 : 0) +
    department
  );
}

/** Period in the wrong order: the end is ignored until fixed. */
export function isPeriodValid(params: RegistryParams) {
  return inOrder(params.from, params.to);
}

/** Both ends set and the end first: the end is left out of the query. */
const inOrder = (from: string, to: string, value: (bound: string) => string | number = String) =>
  !from || !to || value(from) <= value(to);
const flowNumber = (bound: string) => Number(bound.replace(',', '.'));
const end = (from: string, to: string, value?: (bound: string) => string | number) =>
  to && inOrder(from, to, value) ? to : undefined;

/** URL state → API query. Invalid inputs are left out instead of failing the request. */
type Viewer = { id: string; role: Role };

export function toApiQuery(params: RegistryParams, viewer: Viewer): ApplicationListQuery {
  const currentUserId = viewer.id;
  return {
    page: params.page,
    limit: params.limit,
    sort: params.sort,
    q: params.q || undefined,
    areaType: params.area || undefined,
    submissionMethod: params.submission || undefined,
    gasificationType: params.gas || undefined,
    objectType: params.type || undefined,
    objectCategory: params.category || undefined,
    stage: params.stage || undefined,
    engineer: params.engineer || undefined,
    assignee: params.assignee || undefined,
    createdBy:
      params.user === 'mine' ? currentUserId : params.user === 'all' ? undefined : params.user,
    dateFrom: params.from || undefined,
    dateTo: params.to && isPeriodValid(params) ? params.to : undefined,
    connectionType: params.connection || undefined,
    gasFlowFrom: params.flowFrom || undefined,
    gasFlowTo: end(params.flowFrom, params.flowTo, flowNumber),
    tuDateFrom: params.tuFrom || undefined,
    tuDateTo: end(params.tuFrom, params.tuTo),
    responseDateFrom: params.responseFrom || undefined,
    responseDateTo: end(params.responseFrom, params.responseTo),
    // A user's registry is always their department (the server enforces it): nothing to send.
    department:
      seesAllDepartments(viewer.role) && params.department !== 'all'
        ? params.department
        : undefined,
  };
}
