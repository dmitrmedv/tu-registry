import {
  PROCESSING_STAGES,
  TU_DEADLINE_DAYS,
  type ProcessingStage,
  type VtvBoardDto,
  type VtvBoardRowDto,
  formatRegNumber,
  fullAddress,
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
import { onAgreementIds, preTuStatusOf } from './preTuStatus';
import { getWorkload } from './workload.service';

/** Stages before the TU, as on the trackers. */
const IN_WORK: readonly ProcessingStage[] = ['REGISTERED', 'RESPONDED', 'IN_PROGRESS'];
const AFTER_TU = PROCESSING_STAGES.filter((stage) => !IN_WORK.includes(stage));

type Row = {
  _id: mongoose.Types.ObjectId;
  regYear: number;
  regSeq: number;
  regDate: Date;
  department: string;
  customer: string;
  settlement?: string | null;
  objectAddress: string;
  version: number;
  processing?: { tuDate?: Date };
  assignment?: { engineerId: mongoose.Types.ObjectId; engineerName: string };
};

const FIELDS =
  'regYear regSeq regDate department customer settlement objectAddress version processing.tuDate assignment';

/**
 * The head of the ВТВ's dashboard (2026-12-19): the applications in work come from the
 * trackers (same scope, same clock, counted now); those prepared are the TU dated in `year`.
 */
export async function getVtvBoard(actor: Actor, year?: number): Promise<VtvBoardDto> {
  const shownYear = year ?? Number(kyivToday().iso.slice(0, 4));
  const workload = await getWorkload(actor);
  const scope: Record<string, unknown> = { status: 'ACTIVE' };
  const department = departmentScope(actor);
  if (department) scope.department = department;
  // An engineer: only the applications assigned to them (2026-12-19).
  const assigned = assignedScope(actor);
  if (assigned) {
    scope['assignment.engineerId'] = mongoose.trusted({
      $in: assigned.map((id) => new mongoose.Types.ObjectId(id)),
    });
  }
  if (env.PROCESSING_START_DATE) {
    scope.regDate = mongoose.trusted({ $gte: fromIsoDate(env.PROCESSING_START_DATE) });
  }
  const [inWork, prepared, departments, total] = await Promise.all([
    Application.find({
      _id: mongoose.trusted({
        $in: workload.items.map((item) => new mongoose.Types.ObjectId(item.id)),
      }),
    })
      .select(FIELDS)
      .lean<Row[]>(),
    Application.find({
      ...scope,
      'processing.stage': mongoose.trusted({ $in: AFTER_TU }),
      'processing.tuDate': mongoose.trusted({
        $gte: fromIsoDate(`${shownYear}-01-01`),
        $lt: fromIsoDate(`${shownYear + 1}-01-01`),
      }),
    })
      .select(FIELDS)
      .lean<Row[]>(),
    departmentDirectory(),
    // «всього» (2026-12-20): registered in the year shown.
    Application.countDocuments({ ...scope, regYear: shownYear }),
  ]);

  const toRow = (
    row: Row,
    status: VtvBoardRowDto['status'],
    tu: VtvBoardRowDto['tu'],
  ): VtvBoardRowDto => ({
    id: String(row._id),
    regNumber: formatRegNumber(row.regYear, row.regSeq, departments.get(row.department)?.code ?? 0),
    regDate: toIsoDate(row.regDate),
    department: row.department,
    customer: row.customer,
    address: fullAddress(row.settlement ?? null, row.objectAddress),
    version: row.version,
    assignment: row.assignment
      ? { engineerId: String(row.assignment.engineerId), engineerName: row.assignment.engineerName }
      : null,
    status,
    tu,
    tuDate: row.processing?.tuDate ? toIsoDate(row.processing.tuDate) : null,
  });

  const byId = new Map(inWork.map((row) => [String(row._id), row]));
  // TU added without a number (2026-12-20): on agreement with another engineer.
  const onAgreement = await onAgreementIds(inWork.map((row) => row._id));
  const rows = workload.items.flatMap((item) => {
    const row = byId.get(item.id);
    if (!row) return [];
    const status = preTuStatusOf(item.tu, Boolean(row.assignment), onAgreement.has(item.id));
    return [toRow(row, status, item.tu)];
  });

  // In how many working days the TU came (2026-12-19): the same clock, stopped at the TU's date.
  const responses = await ApplicationResponse.find(
    {
      applicationId: mongoose.trusted({ $in: prepared.map((row) => row._id) }),
      cancellation: mongoose.trusted({ $exists: false }),
    },
    { applicationId: 1, responseDate: 1, documentsReceivedAt: 1 },
  ).lean();
  const today = kyivToday().iso;
  const earliest = prepared.map((row) => toIsoDate(row.regDate)).sort()[0] ?? today;
  const exceptions = await loadExceptions(earliest);
  const preparedRows = prepared.map((row) => {
    const tuDate = row.processing?.tuDate ? toIsoDate(row.processing.tuDate) : null;
    const tu = tuDate
      ? tuClock(
          {
            regDate: toIsoDate(row.regDate),
            responses: clockPauses(responses.filter((r) => r.applicationId.equals(row._id))),
            doneOn: tuDate,
            norm: TU_DEADLINE_DAYS,
            today,
          },
          exceptions,
        )
      : null;
    return toRow(row, 'PREPARED', tu);
  });
  return {
    year: shownYear,
    total,
    counts: workload.counts,
    rows: [...rows, ...preparedRows],
  };
}
