import {
  AFTER_TU_STAGES,
  type DeadlineDto,
  type PreTuStatus,
  TU_DEADLINE_DAYS,
} from '@tu-registry/shared';
import mongoose from 'mongoose';
import { kyivToday, toIsoDate } from '../../utils/kyivDate';
import { Application } from '../applications/application.model';
import { loadExceptions } from '../calendar/calendar.service';
import { clockPauses, tuClock } from '../calendar/workingDays';
import { ApplicationResponse } from '../responses/response.model';
import { TechnicalConditions } from '../technicalConditions/technicalConditions.model';

/** Active, before the TU (no summary yet is registered). */
export const tuPendingFilter = () => ({
  status: 'ACTIVE' as const,
  'processing.stage': mongoose.trusted({ $nin: [...AFTER_TU_STAGES] }),
});

/**
 * The ВТВ's status of an application before the TU (2026-12-19/20), one rule for the dashboard
 * and the registry: paused, else past the term (the head acts on it), else the TU on
 * agreement, else assigned or not.
 */
export function preTuStatusOf(
  tu: Pick<DeadlineDto, 'paused' | 'overdueBy'>,
  assigned: boolean,
  onAgreement: boolean,
): PreTuStatus {
  if (tu.paused) return 'CLARIFICATION';
  if (tu.overdueBy > 0) return 'OVERDUE';
  if (onAgreement) return 'AGREEMENT';
  return assigned ? 'IN_WORK' : 'UNASSIGNED';
}

/** The applications whose TU were added without a number yet (2026-12-20). */
export async function onAgreementIds(applicationIds: mongoose.Types.ObjectId[]) {
  const rows = await TechnicalConditions.find(
    { applicationId: mongoose.trusted({ $in: applicationIds }), active: true, tuNumber: null },
    { applicationId: 1 },
  ).lean();
  return new Set(rows.map((row) => String(row.applicationId)));
}

/**
 * The status of each application before the TU that `filter` finds, counted now by the
 * current calendar, as the dashboard counts it.
 */
export async function preTuStatuses(
  filter: Record<string, unknown>,
): Promise<Map<string, PreTuStatus>> {
  const apps = await Application.find({ ...filter, ...tuPendingFilter() })
    .select('regDate assignment')
    .lean<{ _id: mongoose.Types.ObjectId; regDate: Date; assignment?: unknown }[]>();
  if (apps.length === 0) return new Map();
  const ids = apps.map((app) => app._id);
  const today = kyivToday().iso;
  const earliest = apps.map((app) => toIsoDate(app.regDate)).sort()[0]!;
  const [responses, agreement, exceptions] = await Promise.all([
    ApplicationResponse.find(
      {
        applicationId: mongoose.trusted({ $in: ids }),
        cancellation: mongoose.trusted({ $exists: false }),
      },
      { applicationId: 1, responseDate: 1, documentsReceivedAt: 1 },
    ).lean(),
    onAgreementIds(ids),
    loadExceptions(earliest),
  ]);
  return new Map(
    apps.map((app) => {
      const tu = tuClock(
        {
          regDate: toIsoDate(app.regDate),
          responses: clockPauses(responses.filter((r) => r.applicationId.equals(app._id))),
          doneOn: null,
          norm: TU_DEADLINE_DAYS,
          today,
        },
        exceptions,
      );
      const id = String(app._id);
      return [id, preTuStatusOf(tu, Boolean(app.assignment), agreement.has(id))];
    }),
  );
}
