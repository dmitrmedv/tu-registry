import { ApplicationChange } from './modules/applications/applicationChange.model';
import { Application } from './modules/applications/application.model';
import { AuditLog } from './modules/audit/auditLog.model';
import { CalendarDay } from './modules/calendar/calendarDay.model';
import { TechnicalConditions } from './modules/technicalConditions/technicalConditions.model';
import { TuPayment } from './modules/tuPayments/tuPayment.model';
import { ApplicationResponse } from './modules/responses/response.model';
import { Department } from './modules/departments/department.model';
import { Engineer } from './modules/engineers/engineer.model';
import { Estimate } from './modules/estimates/estimate.model';
import { RefreshSession } from './modules/auth/refreshSession.model';
import { Counter } from './modules/numbering/counter.model';
import { UserPreference } from './modules/preferences/userPreference.model';
import { Signer } from './modules/signers/signer.model';
import { Subcontract } from './modules/subcontracts/subcontract.model';
import { Subcontractor } from './modules/subcontractors/subcontractor.model';
import { DesignOrganization } from './modules/designOrganizations/designOrganization.model';
import { InstallationOrganization } from './modules/supervisors/installationOrganization.model';
import { Supervisor } from './modules/supervisors/supervisor.model';
import { Installation } from './modules/installations/installation.model';
import { TieIn } from './modules/tieIns/tieIn.model';
import { User } from './modules/users/user.model';
import { Agreement } from './modules/agreements/agreement.model';
import { Bill } from './modules/bills/bill.model';
import { Contract } from './modules/contracts/contract.model';
import { Invoice } from './modules/invoices/invoice.model';
import { Project } from './modules/projects/project.model';
import { Supplier } from './modules/supplier/supplier.model';
import { PriceProtocol } from './modules/priceProtocols/priceProtocol.model';

/** Every model, for index synchronization and test setup. */
export const allModels = [
  Department,
  User,
  Engineer,
  CalendarDay,
  ApplicationResponse,
  TechnicalConditions,
  TuPayment,
  Application,
  ApplicationChange,
  Counter,
  AuditLog,
  RefreshSession,
  UserPreference,
  // New collections of 2026-12-01: their unique indexes come from `db:indexes`.
  Subcontractor,
  Subcontract,
  Signer,
  // New collections of 2026-12-02.
  Supervisor,
  InstallationOrganization,
  Installation,
  TieIn,
  // New collection of 2026-12-12.
  DesignOrganization,
  // Its index changed for the queues of construction (2026-12-13): one current per queue.
  Estimate,
  // The card's documents, left out before (2026-12-13): their unique indexes come from
  // `db:indexes` too, not only from a development server's autoIndex.
  Contract,
  Project,
  Invoice,
  Bill,
  Agreement,
  // New collection of 2026-12-20: the supplier's details on the bills.
  Supplier,
  // New collection of 2026-12-21: the price protocols of the technical conditions.
  PriceProtocol,
] as const;
