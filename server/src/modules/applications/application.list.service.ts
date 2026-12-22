import {
  AFTER_TU_STAGES,
  type ApplicationListItemDto,
  type ApplicationListQueryData,
  codesByLabel,
  type Department,
  formatRegNumber,
  type Paginated,
  type PreTuStatus,
  type ProcessingStage,
  type RegistryStage,
} from '@tu-registry/shared';
import mongoose from 'mongoose';
import { toIsoDate } from '../../utils/kyivDate';
import { departmentDirectory } from '../departments/department.service';
import { preTuStatuses } from '../processing/preTuStatus';
import {
  buildListFilter,
  isPreTuStatus,
  searchedNumber,
  CODES_BY_NAME,
  type ComputedSortField,
  type ListSort,
  listSort,
  UKRAINIAN,
} from './application.query';
import { Application } from './application.model';

type ListedApplication = {
  _id: mongoose.Types.ObjectId;
  regYear: number;
  regSeq: number;
  regDate: Date;
  department: Department;
  customer: string;
  customerRepresentative?: string;
  accountNumber?: string;
  settlement?: string;
  objectAddress: string;
  areaType?: ApplicationListItemDto['areaType'];
  submissionMethod?: ApplicationListItemDto['submissionMethod'];
  gasificationType?: ApplicationListItemDto['gasificationType'];
  objectType: ApplicationListItemDto['objectType'];
  objectCategory: ApplicationListItemDto['objectCategory'];
  objectCategoryOther?: string;
  registrationMode: ApplicationListItemDto['registrationMode'];
  status: ApplicationListItemDto['status'];
  createdBy: { _id: mongoose.Types.ObjectId; fullName: string } | null;
  assignment?: { engineerName: string };
  processing?: {
    stage: ProcessingStage;
    lastResponseDate?: Date;
    lastResponseNumber?: string;
    tuDate?: Date;
    tuNumber?: string;
    contractNumber?: string;
    gasFlow?: number;
    connectionType?: ApplicationListItemDto['connectionType'];
    engineerName?: string;
  };
};

const LIST_FIELDS = [
  'regYear',
  'regSeq',
  'regDate',
  'department',
  'customer',
  'customerRepresentative',
  'accountNumber',
  'settlement',
  'objectAddress',
  'areaType',
  'submissionMethod',
  'gasificationType',
  'objectType',
  'objectCategory',
  'objectCategoryOther',
  'registrationMode',
  'status',
  'createdBy',
  'processing',
  'assignment',
] as const;

type Page = { filter: Record<string, unknown>; skip: number; limit: number };

function findIndexed({ filter, skip, limit }: Page, sort: Extract<ListSort, { kind: 'indexed' }>) {
  const query = Application.find(filter).sort(sort.sort).skip(skip).limit(limit);
  if (sort.collation) query.collation(sort.collation);
  return query
    .select(LIST_FIELDS.join(' '))
    .populate('createdBy', 'fullName')
    .lean<ListedApplication[]>();
}

/**
 * Sorting by a name that is not stored (an enum value's name, the author's name) happens after
 * filtering, in the database's memory: no index can serve it. Acceptable for this registry's
 * size; see docs/ARCHITECTURE.md (stage 12).
 */
async function findComputed(
  { filter, skip, limit }: Page,
  { field, dir }: Extract<ListSort, { kind: 'computed' }>,
  statuses: Map<string, PreTuStatus> | null,
) {
  const rows = await Application.aggregate<ListedApplication>(
    [
      { $match: filter },
      ...(await sortKeyStages(field, statuses)),
      { $sort: { sortKey: dir, regYear: dir, regSeq: dir } },
      { $skip: skip },
      { $limit: limit },
      { $project: Object.fromEntries(LIST_FIELDS.map((key) => [key, 1])) },
    ],
    { collation: UKRAINIAN },
  );
  // populate() types its result as the model's document; these rows keep their own shape.
  const populated: unknown = await Application.populate(rows, {
    path: 'createdBy',
    select: 'fullName',
  });
  return populated as ListedApplication[];
}

/** Stored values of the processing summary, sorted as they are (text by Ukrainian collation). */
const STORED_KEYS = {
  lastResponseNumber: '$processing.lastResponseNumber',
  tuNumber: '$processing.tuNumber',
  contractNumber: '$processing.contractNumber',
  gasFlow: '$processing.gasFlow',
  engineer: '$processing.engineerName',
} as const;

/** Values sorted by the alphabetical order of their names: the position is the key. */
const ENUM_KEYS = {
  objectType: '$objectType',
  objectCategory: '$objectCategory',
  areaType: '$areaType',
  submissionMethod: '$submissionMethod',
  gasificationType: '$gasificationType',
  connectionType: '$processing.connectionType',
  // «Стан»: see `sortKeyStages`, counted now before the TU (2026-12-20).
} as const;

/** The stages that put `sortKey` on each row for `field`. */
async function sortKeyStages(field: ComputedSortField, statuses: Map<string, PreTuStatus> | null) {
  if (field === 'stage') {
    // Before the TU, the status counted now (2026-12-20): matched by id.
    const byStatus = new Map<PreTuStatus, mongoose.Types.ObjectId[]>();
    for (const [id, status] of statuses ?? []) {
      byStatus.set(status, [...(byStatus.get(status) ?? []), new mongoose.Types.ObjectId(id)]);
    }
    const stage = {
      $cond: [
        { $eq: ['$status', 'ANNULLED'] },
        'ANNULLED',
        {
          $switch: {
            branches: [...byStatus].map(([status, ids]) => ({
              case: { $in: ['$_id', ids] },
              then: status,
            })),
            default: { $ifNull: ['$processing.stage', 'UNASSIGNED'] },
          },
        },
      ],
    };
    return [{ $addFields: { sortKey: { $indexOfArray: [CODES_BY_NAME.stage, stage] } } }];
  }
  if (field === 'createdBy') {
    return [
      {
        $lookup: {
          from: 'users',
          localField: 'createdBy',
          foreignField: '_id',
          pipeline: [{ $project: { fullName: 1 } }],
          as: 'author',
        },
      },
      { $addFields: { sortKey: { $first: '$author.fullName' } } },
    ];
  }
  if (field in STORED_KEYS) {
    return [{ $addFields: { sortKey: STORED_KEYS[field as keyof typeof STORED_KEYS] } }];
  }
  if (field === 'department') {
    // Departments live in the database: their names are read now.
    const departments = [...(await departmentDirectory()).values()];
    const codes = codesByLabel(Object.fromEntries(departments.map((d) => [d.id, d.name])));
    return [{ $addFields: { sortKey: { $indexOfArray: [codes, '$department'] } } }];
  }
  const enumField = field as keyof typeof ENUM_KEYS;
  return [
    {
      $addFields: {
        sortKey: { $indexOfArray: [CODES_BY_NAME[enumField], ENUM_KEYS[enumField]] },
      },
    },
  ];
}

const isAfterTu = (stage?: ProcessingStage): stage is (typeof AFTER_TU_STAGES)[number] =>
  !!stage && (AFTER_TU_STAGES as readonly string[]).includes(stage);

/** One page of the registry. Filtering, sorting and paging happen in the database. */
/** `assignedTo`: a ВТВ engineer's engineers — only their applications (2026-12-19). */
export async function listApplications(
  query: ApplicationListQueryData,
  assignedTo?: string[],
): Promise<Paginated<ApplicationListItemDto>> {
  const departments = await departmentDirectory();
  const searchedCode = searchedNumber(query)?.departmentCode;
  const numberDepartment =
    searchedCode === undefined
      ? undefined
      : ([...departments.values()].find((d) => d.code === searchedCode)?.id ?? null);
  const page: Page = {
    filter: {
      ...buildListFilter(query, numberDepartment),
      ...(assignedTo && {
        'assignment.engineerId': mongoose.trusted({
          $in: assignedTo.map((id) => new mongoose.Types.ObjectId(id)),
        }),
      }),
    },
    skip: (query.page - 1) * query.limit,
    limit: query.limit,
  };
  const sort = listSort(query.sort);
  // The ВТВ's statuses before the TU are counted now (2026-12-20): for the «Стан» filter and
  // sort of every application found, else for the page's rows only.
  const wholeScope =
    (query.stage && isPreTuStatus(query.stage)) ||
    (sort.kind === 'computed' && sort.field === 'stage');
  const statuses = wholeScope ? await preTuStatuses(page.filter) : null;
  if (statuses && query.stage && isPreTuStatus(query.stage)) {
    const ids = [...statuses].flatMap(([id, status]) =>
      status === query.stage ? [new mongoose.Types.ObjectId(id)] : [],
    );
    page.filter = { ...page.filter, _id: mongoose.trusted({ $in: ids }) };
  }
  const [rows, total] = await Promise.all([
    sort.kind === 'indexed' ? findIndexed(page, sort) : findComputed(page, sort, statuses),
    Application.countDocuments(page.filter),
  ]);
  const rowStatuses =
    statuses ?? (await preTuStatuses({ _id: mongoose.trusted({ $in: rows.map((r) => r._id) }) }));
  const stageOf = (row: ListedApplication): RegistryStage =>
    row.status === 'ANNULLED'
      ? 'ANNULLED'
      : (rowStatuses.get(String(row._id)) ??
        (isAfterTu(row.processing?.stage) ? row.processing!.stage : 'UNASSIGNED'));

  return {
    data: rows.map((row) => ({
      id: String(row._id),
      regNumber: formatRegNumber(
        row.regYear,
        row.regSeq,
        departments.get(row.department)?.code ?? 0,
      ),
      regYear: row.regYear,
      regSeq: row.regSeq,
      regDate: toIsoDate(row.regDate),
      department: row.department,
      customer: row.customer,
      customerRepresentative: row.customerRepresentative ?? null,
      accountNumber: row.accountNumber ?? null,
      settlement: row.settlement ?? null,
      objectAddress: row.objectAddress,
      areaType: row.areaType ?? null,
      submissionMethod: row.submissionMethod ?? null,
      gasificationType: row.gasificationType ?? null,
      objectType: row.objectType,
      objectCategory: row.objectCategory,
      objectCategoryOther: row.objectCategoryOther ?? null,
      registrationMode: row.registrationMode,
      status: row.status,
      createdBy: row.createdBy
        ? { id: String(row.createdBy._id), fullName: row.createdBy.fullName }
        : { id: '', fullName: '—' },
      stage: stageOf(row),
      lastResponseDate: row.processing?.lastResponseDate
        ? toIsoDate(row.processing.lastResponseDate)
        : null,
      lastResponseNumber: row.processing?.lastResponseNumber ?? null,
      tuDate: row.processing?.tuDate ? toIsoDate(row.processing.tuDate) : null,
      tuNumber: row.processing?.tuNumber ?? null,
      contractNumber: row.processing?.contractNumber ?? null,
      gasFlow: row.processing?.gasFlow ?? null,
      connectionType: row.processing?.connectionType ?? null,
      engineerName: row.processing?.engineerName ?? null,
      assigneeName: row.assignment?.engineerName ?? null,
    })),
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}
