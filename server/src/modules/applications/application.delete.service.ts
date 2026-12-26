import { formatRegNumber } from '@tu-registry/shared';
import { inTransaction } from '../../utils/db';
import { toIsoDate } from '../../utils/kyivDate';
import { type RequestContext, recordAudit } from '../audit/audit.service';
import { contractFiles } from '../contracts/contract.dto';
import { Contract } from '../contracts/contract.model';
import { Estimate } from '../estimates/estimate.model';
import { estimateFiles } from '../estimates/estimate.service';
import { Invoice } from '../invoices/invoice.model';
import { Bill } from '../bills/bill.model';
import { Agreement } from '../agreements/agreement.model';
import { billFiles, type BillRecord } from '../bills/bill.service';
import { invoiceFiles } from '../invoices/invoice.service';
import { Project } from '../projects/project.model';
import { PROJECT_FILE_FIELDS, type ProjectRecord, projectFiles } from '../projects/project.service';
import { departmentCode } from '../departments/department.service';
import { documentFileIds, wordDocumentFiles } from '../documents/document.dto';
import { PAYMENT_FILE_FIELDS, paymentFiles } from '../tuPayments/tuPayment.dto';
import { TuPayment } from '../tuPayments/tuPayment.model';
import { ApplicationResponse } from '../responses/response.model';
import { TechnicalConditions } from '../technicalConditions/technicalConditions.model';
import { deleteScanFile, deleteStoredFile } from '../scans/scan.storage';
import type { Actor } from './application.access';
import { loadApplication, versionConflict } from './application.edit.service';
import { Installation } from '../installations/installation.model';
import { Subcontract } from '../subcontracts/subcontract.model';
import { TieIn } from '../tieIns/tieIn.model';
import { TIE_IN_FILE_FIELDS, tieInFiles } from '../tieIns/tieIn.service';
import { SUBCONTRACT_FILE_FIELDS, subcontractFiles } from '../subcontracts/subcontract.service';
import { Application } from './application.model';
import { ApplicationChange } from './applicationChange.model';

/**
 * Admin only (enforced by the route). Removes the application with its change history and
 * its responses, technical conditions, payments, contracts, projects, estimates, invoices, bills, subcontracts, installations and tie-ins (with every file they ever had); the
 * number becomes free for manual entry (the automatic counter never goes back). The audit
 * entry keeps the number and date only — customer data does not belong in the audit log.
 */
export async function deleteApplication(
  id: string,
  version: number,
  actor: Actor,
  context: RequestContext,
) {
  const current = await loadApplication(id, actor);
  if (version !== current.version) throw versionConflict();
  const code = await departmentCode(current.department);
  // Every document of the application, for their files (all versions) after the commit.
  const byApplication = { applicationId: current._id };
  const conditions = await TechnicalConditions.find(byApplication)
    .select('scan previousScans document')
    .lean();
  const responses = await ApplicationResponse.find(byApplication)
    .select('scan previousScans document')
    .lean();
  const documents = [...responses, ...conditions];
  // The Word documents of the conditions (2026-12-19) and the responses (2026-12-26).
  const wordDocuments = wordDocumentFiles(documents);
  const payments = await TuPayment.find(byApplication).select(PAYMENT_FILE_FIELDS).lean();
  const contracts = await Contract.find(byApplication).select('document scan').lean();
  const projects = await Project.find(byApplication)
    .select(PROJECT_FILE_FIELDS)
    .lean<ProjectRecord[]>();
  const estimates = await Estimate.find(byApplication).select('scan imd').lean();
  const invoices = await Invoice.find(byApplication).select('scan basis').lean();
  const bills = await Bill.find(byApplication).select('lines').lean<BillRecord[]>();
  const subcontracts = await Subcontract.find(byApplication).select(SUBCONTRACT_FILE_FIELDS).lean();
  const tieIns = await TieIn.find(byApplication).select(TIE_IN_FILE_FIELDS).lean();
  const files = [...(current.scan ? [current.scan.fileId] : []), ...documentFileIds(documents)];

  await inTransaction(async (session) => {
    const { deletedCount } = await Application.deleteOne(
      { _id: current._id, version },
      { session },
    );
    if (deletedCount === 0) throw versionConflict();
    await ApplicationChange.deleteMany({ applicationId: current._id }, { session });
    await ApplicationResponse.deleteMany({ applicationId: current._id }, { session });
    await TechnicalConditions.deleteMany({ applicationId: current._id }, { session });
    await TuPayment.deleteMany({ applicationId: current._id }, { session });
    await Contract.deleteMany({ applicationId: current._id }, { session });
    await Project.deleteMany({ applicationId: current._id }, { session });
    await Estimate.deleteMany({ applicationId: current._id }, { session });
    await Invoice.deleteMany({ applicationId: current._id }, { session });
    await Bill.deleteMany({ applicationId: current._id }, { session });
    await Agreement.deleteMany({ applicationId: current._id }, { session });
    await Subcontract.deleteMany({ applicationId: current._id }, { session });
    await Installation.deleteMany({ applicationId: current._id }, { session });
    await TieIn.deleteMany({ applicationId: current._id }, { session });
    await recordAudit(
      {
        action: 'APPLICATION_DELETED',
        actor: actor.id,
        entityType: 'Application',
        entityId: current._id,
        details: {
          regNumber: formatRegNumber(current.regYear, current.regSeq, code),
          regDate: toIsoDate(current.regDate),
        },
      },
      context,
      session,
    );
  });
  // After the commit: a failed deletion must not lose the files of a still existing application.
  await Promise.all([
    ...files.map(deleteScanFile),
    ...[
      ...wordDocuments,
      ...paymentFiles(payments),
      ...contractFiles(contracts),
      ...projectFiles(projects),
      ...estimateFiles(estimates),
      ...invoiceFiles(invoices),
      ...billFiles(bills),
      ...subcontractFiles(subcontracts),
      ...tieInFiles(tieIns),
    ].map(({ fileId, type }) => deleteStoredFile(fileId, type)),
  ]);
}
