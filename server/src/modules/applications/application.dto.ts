import { type ApplicationDto, formatRegNumber } from '@tu-registry/shared';
import { toIsoDate } from '../../utils/kyivDate';
import { deadlinesTracked } from '../processing/deadlinesTracked';
import type { Application } from './application.model';

export type ApplicationDocument = InstanceType<typeof Application>;
type Author = { id: string; fullName: string };

/** The only way an application leaves the server: an explicit list of fields. */
/** `departmentCode`: the current code of the application's department (it goes into the number). */
export function toApplicationDto(
  app: ApplicationDocument,
  departmentCode: number,
  people: {
    author: Author;
    annulledBy?: Author | null;
    scanUploader?: Author | null;
    assigner?: Author | null;
  },
): ApplicationDto {
  const { author, annulledBy, scanUploader, assigner } = people;
  return {
    id: app.id as string,
    regNumber: formatRegNumber(app.regYear, app.regSeq, departmentCode),
    regYear: app.regYear,
    regSeq: app.regSeq,
    regDate: toIsoDate(app.regDate),
    department: app.department,
    customer: app.customer,
    customerRepresentative: app.customerRepresentative ?? null,
    accountNumber: app.accountNumber ?? null,
    inventoryNumber: app.inventoryNumber ?? null,
    phone: app.phone,
    email: app.email ?? null,
    extraPhones: [...(app.extraPhones ?? [])],
    extraEmails: [...(app.extraEmails ?? [])],
    settlement: app.settlement ?? null,
    objectAddress: app.objectAddress,
    areaType: app.areaType ?? null,
    submissionMethod: app.submissionMethod ?? null,
    gasificationType: app.gasificationType ?? null,
    objectType: app.objectType,
    objectCategory: app.objectCategory,
    objectCategoryOther: app.objectCategoryOther ?? null,
    comment: app.comment ?? null,
    projectDeveloper: app.projectDeveloper ?? null,
    connectionContractor: app.connectionContractor ?? null,
    meterInstaller: app.meterInstaller ?? null,
    equipmentSupplier: app.equipmentSupplier ?? null,
    registrationMode: app.registrationMode,
    status: app.status,
    createdBy: author,
    annulment:
      app.annulment && annulledBy
        ? {
            reason: app.annulment.reason,
            at: app.annulment.at.toISOString(),
            by: annulledBy,
          }
        : null,
    scan:
      app.scan && scanUploader
        ? {
            name: app.scan.name,
            size: app.scan.size,
            uploadedAt: app.scan.uploadedAt.toISOString(),
            uploadedBy: scanUploader,
          }
        : null,
    stage: app.processing?.stage ?? 'REGISTERED',
    deadlinesTracked: deadlinesTracked(app.regDate),
    assignment: app.assignment
      ? {
          engineerId: String(app.assignment.engineerId),
          engineerName: app.assignment.engineerName,
          assignedAt: app.assignment.assignedAt.toISOString(),
          assignedBy: assigner ?? { id: String(app.assignment.assignedBy), fullName: '—' },
        }
      : null,
    createdAt: (app.get('createdAt') as Date).toISOString(),
    updatedAt: (app.get('updatedAt') as Date).toISOString(),
    version: app.version,
  };
}
