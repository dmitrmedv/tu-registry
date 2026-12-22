import {
  DUE_SOON_DAYS,
  PROCESSING_STAGES,
  type ProcessingStage,
  TU_DEADLINE_DAYS,
  type WorkloadCountsDto,
  type WorkloadDto,
  type WorkloadItemDto,
  formatRegNumber,
  tuWarningLevel,
} from '@tu-registry/shared';
import mongoose from 'mongoose';
import { env } from '../../config/env';
import { fromIsoDate, kyivToday, toIsoDate } from '../../utils/kyivDate';
import { type Actor, assignedScope, departmentScope } from '../applications/application.access';
import { Application } from '../applications/application.model';
import { loadExceptions } from '../calendar/calendar.service';
import { clockPauses, tuClock } from '../calendar/workingDays';
import { departmentDirectory } from '../departments/department.service';
import { ApplicationResponse } from '../responses/response.model';

/** Stages before the TU: the application is in the ВТВ's work. */
const IN_WORK: readonly ProcessingStage[] = ['REGISTERED', 'RESPONDED', 'IN_PROGRESS'];
const AFTER_TU = PROCESSING_STAGES.filter((stage) => !IN_WORK.includes(stage));

type Row = {
  _id: mongoose.Types.ObjectId;
  regYear: number;
  regSeq: number;
  regDate: Date;
  department: string;
  customer: string;
  processing?: { stage: ProcessingStage; tuDate?: Date };
  assignment?: { engineerId: mongoose.Types.ObjectId; engineerName: string };
};

const emptyCounts = (): WorkloadCountsDto => ({
  inWork: 0,
  unassigned: 0,
  paused: 0,
  overdue: 0,
  dueSoon: 0,
  preparedThisMonth: 0,
});

/** The most urgent first: overdue (most days past first), by days left; paused last. */
const urgency = (a: WorkloadItemDto, b: WorkloadItemDto) =>
  Number(a.tu.paused) - Number(b.tu.paused) ||
  a.tu.remaining - b.tu.remaining ||
  a.regDate.localeCompare(b.regDate);

/**
 * The ВТВ's trackers (decision 104, stage 4, 2026-12-19): counted now by the current calendar,
 * never stored. Applications registered before deadlines were tracked are left out.
 */
export async function getWorkload(actor: Actor): Promise<WorkloadDto> {
  const today = kyivToday().iso;
  const scope: Record<string, unknown> = { status: 'ACTIVE' };
  const department = departmentScope(actor);
  if (department) scope.department = department;
  const assigned = assignedScope(actor);
  if (assigned) {
    scope['assignment.engineerId'] = mongoose.trusted({
      $in: assigned.map((id) => new mongoose.Types.ObjectId(id)),
    });
  }
  if (env.PROCESSING_START_DATE) {
    scope.regDate = mongoose.trusted({ $gte: fromIsoDate(env.PROCESSING_START_DATE) });
  }
  const fields = 'regYear regSeq regDate department customer processing assignment';
  const [inWork, prepared, departments] = await Promise.all([
    // No summary yet is registered.
    Application.find({ ...scope, 'processing.stage': mongoose.trusted({ $nin: AFTER_TU }) })
      .select(fields)
      .lean<Row[]>(),
    Application.find({
      ...scope,
      'processing.stage': mongoose.trusted({ $in: AFTER_TU }),
      'processing.tuDate': mongoose.trusted({ $gte: fromIsoDate(`${today.slice(0, 7)}-01`) }),
    })
      .select('assignment')
      .lean<Pick<Row, 'assignment'>[]>(),
    departmentDirectory(),
  ]);

  const responses = await ApplicationResponse.find(
    {
      applicationId: mongoose.trusted({ $in: inWork.map((row) => row._id) }),
      cancellation: mongoose.trusted({ $exists: false }),
    },
    { applicationId: 1, responseDate: 1, documentsReceivedAt: 1 },
  ).lean();
  const earliest = inWork.map((row) => toIsoDate(row.regDate)).sort()[0] ?? today;
  const exceptions = await loadExceptions(earliest);

  const counts = emptyCounts();
  const engineers = new Map<string, WorkloadDto['byEngineer'][number]>();
  const of = (assignment: Row['assignment']) => {
    const key = assignment ? String(assignment.engineerId) : '';
    let entry = engineers.get(key);
    if (!entry) {
      entry = {
        engineerId: assignment ? key : null,
        engineerName: assignment?.engineerName ?? null,
        ...emptyCounts(),
      };
      engineers.set(key, entry);
    }
    return entry;
  };
  const add = (assignment: Row['assignment'], field: keyof WorkloadCountsDto) => {
    counts[field] += 1;
    of(assignment)[field] += 1;
  };

  const items = inWork.map((row): WorkloadItemDto => {
    const regDate = toIsoDate(row.regDate);
    const tu = tuClock(
      {
        regDate,
        responses: clockPauses(responses.filter((r) => r.applicationId.equals(row._id))),
        doneOn: null,
        norm: TU_DEADLINE_DAYS,
        today,
      },
      exceptions,
    );
    add(row.assignment, 'inWork');
    if (!row.assignment) add(row.assignment, 'unassigned');
    if (tu.paused) add(row.assignment, 'paused');
    else if (tu.overdueBy > 0) add(row.assignment, 'overdue');
    else if (tu.remaining <= DUE_SOON_DAYS) add(row.assignment, 'dueSoon');
    return {
      id: String(row._id),
      regNumber: formatRegNumber(
        row.regYear,
        row.regSeq,
        departments.get(row.department)?.code ?? 0,
      ),
      regDate,
      department: row.department,
      customer: row.customer,
      stage: row.processing?.stage ?? 'REGISTERED',
      assigneeName: row.assignment?.engineerName ?? null,
      tu,
      warning: tuWarningLevel(tu),
    };
  });
  for (const row of prepared) add(row.assignment, 'preparedThisMonth');

  return {
    counts,
    // By name; the unassigned last.
    byEngineer: [...engineers.values()].sort(
      (a, b) =>
        Number(a.engineerId === null) - Number(b.engineerId === null) ||
        (a.engineerName ?? '').localeCompare(b.engineerName ?? '', 'uk'),
    ),
    items: items.sort(urgency),
  };
}
