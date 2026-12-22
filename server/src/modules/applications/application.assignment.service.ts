import {
  type AssignApplicationInput,
  canAssignEngineers,
  formatRegNumber,
} from '@tu-registry/shared';
import { ApiError } from '../../utils/ApiError';
import { inTransaction } from '../../utils/db';
import { type RequestContext, recordAccessDenied, recordAudit } from '../audit/audit.service';
import { departmentCode } from '../departments/department.service';
import { Engineer } from '../engineers/engineer.model';
import type { Actor } from './application.access';
import { getApplication, loadApplication, versionConflict } from './application.edit.service';
import { Application } from './application.model';
import { ApplicationChange } from './applicationChange.model';

const engineerError = (message: string) =>
  new ApiError(400, 'VALIDATION_ERROR', message, {
    formErrors: [],
    fieldErrors: { engineerId: [message] },
  });

/**
 * The head of the ВТВ (or an admin) chooses who prepares the TU and the response, or clears
 * the choice (2026-12-19, decision 104): an active engineer of the application's department,
 * the head's own record among them. The name is kept as when assigned.
 */
export async function assignEngineer(
  id: string,
  { engineerId, version }: AssignApplicationInput,
  actor: Actor,
  context: RequestContext,
) {
  if (!canAssignEngineers(actor.role)) {
    await recordAccessDenied(actor.id, { applicationId: id, required: 'VTV_HEAD' }, context);
    throw ApiError.forbidden('Призначати виконавця може начальник ВТВ');
  }
  const current = await loadApplication(id, actor);
  if (current.status !== 'ACTIVE') {
    throw new ApiError(409, 'APPLICATION_ANNULLED', 'Заяву анульовано');
  }
  if (version !== current.version) throw versionConflict();
  const previous = current.assignment ?? null;
  if (String(previous?.engineerId ?? null) === String(engineerId)) return getApplication(id, actor);

  let engineerName: string | null = null;
  if (engineerId) {
    const engineer = await Engineer.findById(engineerId).lean();
    if (!engineer || engineer.department !== current.department) {
      throw engineerError('Оберіть інженера управління заяви');
    }
    if (!engineer.isActive) throw engineerError('Інженера деактивовано');
    engineerName = engineer.fullName;
  }

  await inTransaction(async (session) => {
    const { modifiedCount } = await Application.updateOne(
      { _id: current._id, version, status: 'ACTIVE' },
      engineerId
        ? {
            $set: {
              assignment: {
                engineerId,
                engineerName,
                assignedAt: new Date(),
                assignedBy: actor.id,
              },
              updatedBy: actor.id,
            },
            $inc: { version: 1 },
          }
        : { $unset: { assignment: 1 }, $set: { updatedBy: actor.id }, $inc: { version: 1 } },
      { session },
    );
    if (modifiedCount === 0) throw versionConflict();
    await ApplicationChange.create(
      [
        {
          applicationId: current._id,
          changedBy: actor.id,
          action: 'UPDATED',
          changes: [
            {
              field: 'assignment',
              oldValue: previous?.engineerName ?? null,
              newValue: engineerName,
            },
          ],
        },
      ],
      { session },
    );
    await recordAudit(
      {
        action: 'APPLICATION_ASSIGNED',
        actor: actor.id,
        entityType: 'Application',
        entityId: current._id,
        details: {
          regNumber: formatRegNumber(
            current.regYear,
            current.regSeq,
            await departmentCode(current.department),
          ),
          from: previous?.engineerName ?? null,
          to: engineerName,
        },
      },
      context,
      session,
    );
  });
  return getApplication(id, actor);
}
