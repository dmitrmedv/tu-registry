import { connectDb, disconnectDb } from '../config/db';
import { env } from '../config/env';
import { logger } from '../config/logger';
import {
  addAgreementKinds,
  backfillAgreementSigners,
} from '../modules/agreements/agreement.migration';
import { ensureInitialDepartments } from '../modules/departments/department.service';
import { moveDepartmentSignersToRegister } from '../modules/signers/signer.migration';
import { migrateInstallations } from '../modules/installations/installation.service';
import { ensureInitialSupervisors } from '../modules/supervisors/supervisor.service';
import {
  assignDefaultDepartment,
  backfillAreaType,
  backfillObjectCategory,
  backfillProcessing,
  backfillSettlement,
  backfillTechnicalConditionsCustomer,
  dropYearWideUniqueNumberIndex,
  moveCadastralNumberIntoAddress,
  moveCountersToDefaultDepartment,
} from '../modules/applications/application.migration';
import { giveEstimatesQueue, moveProjectEstimates } from '../modules/estimates/estimate.migration';
import { moveDesignOrganizationsToRegister } from '../modules/designOrganizations/designOrganization.migration';
import { dropInvoiceScans } from '../modules/invoices/invoice.migration';
import { dropSubcontractApplicationIndex } from '../modules/subcontracts/subcontract.migration';
import { dropInstallationKindIndex } from '../modules/installations/installation.migration';
import { dropBillAgreementIndex, moveBillPaymentsToList } from '../modules/bills/bill.migration';
import { ensureInitialSupplier } from '../modules/supplier/supplier.service';

/** Data changes required by new schema rules. Safe to run repeatedly (and on every deploy). */
async function main() {
  await connectDb(env.MONGO_URI);
  try {
    // First: everything below may refer to the initial departments.
    const departments = await ensureInitialDepartments();
    logger.info({ departments }, 'Initial departments added');
    const categorized = await backfillObjectCategory();
    logger.info({ categorized }, 'Applications without a category set to OTHER');
    const settled = await backfillSettlement();
    logger.info({ settled }, 'Settlements moved out of addresses');
    const cadastral = await moveCadastralNumberIntoAddress();
    logger.info(cadastral, 'Cadastral numbers moved into addresses (skipped: address too long)');
    // After the settlements: the area type is derived from them.
    const areas = await backfillAreaType();
    logger.info({ areas }, 'Area types derived from settlements');
    const assigned = await assignDefaultDepartment();
    logger.info(assigned, 'Users and applications without a department set to Одеське');
    const counters = await moveCountersToDefaultDepartment();
    logger.info({ counters }, 'Year counters moved to Одеське');
    const droppedIndex = await dropYearWideUniqueNumberIndex();
    logger.info({ droppedIndex }, 'Year-wide unique number index dropped');
    // Before the summaries: they count the payments in the lists.
    const billPayments = await moveBillPaymentsToList();
    logger.info({ billPayments }, 'Bills: the single payment of a line moved into its list');
    const processing = await backfillProcessing();
    logger.info({ processing }, 'Processing summaries filled in');
    // After the settlements: the address of the conditions includes it.
    const tuCustomers = await backfillTechnicalConditionsCustomer();
    logger.info({ tuCustomers }, 'Technical conditions given the application customer and address');
    const estimates = await moveProjectEstimates();
    logger.info({ estimates }, 'Estimates moved out of projects into their own collection');
    const invoiceScans = await dropInvoiceScans();
    logger.info({ invoiceScans }, 'Invoice scans deleted');
    const billIndex = await dropBillAgreementIndex();
    logger.info({ billIndex }, 'Bill index per agreement replaced: standard bills left out');
    const signers = await backfillAgreementSigners();
    logger.info(signers, 'Agreement signers: Одеське given the template signer, agreements a copy');
    const agreementKinds = await addAgreementKinds();
    logger.info(
      { agreementKinds },
      'Agreements made ordinary; one valid of each kind per calculation',
    );
    // After the agreements' signers: Одеське's template signer goes into the register too.
    const registered = await moveDepartmentSignersToRegister();
    logger.info({ registered }, 'Department signers moved into the register of signers');
    // The installation organizations and their people (2026-12-02): into an empty register.
    const supervisors = await ensureInitialSupervisors();
    logger.info(supervisors, 'Initial installation organizations and supervisors put in');
    // Installations of the first version (МД / СВП as a word, no kind): the register's ones.
    const installations = await migrateInstallations();
    logger.info({ installations }, 'Installations given their organization and kind');
    // The design organizations typed in the projects (2026-12-12): into the register, linked.
    const designOrganizations = await moveDesignOrganizationsToRegister();
    logger.info(designOrganizations, 'Design organizations of the projects put in the register');
    // Queues of construction (2026-12-13): the estimates before are the first queue's.
    const estimateQueues = await giveEstimatesQueue();
    logger.info({ estimateQueues }, 'Estimates given their queue; one current per queue');
    const subcontractIndex = await dropSubcontractApplicationIndex();
    logger.info(
      { subcontractIndex },
      'Subcontracts: one valid per calculation, not per application',
    );
    const installationIndex = await dropInstallationKindIndex();
    logger.info({ installationIndex }, 'Installations: one valid of a kind per calculation');
    // The supplier's details on the bills the registry makes (2026-12-20): into an empty record.
    const supplier = await ensureInitialSupplier();
    logger.info({ supplier }, 'Supplier details put in');
  } finally {
    await disconnectDb();
  }
}

main().catch((error: unknown) => {
  logger.fatal({ err: error }, 'Migration failed');
  process.exitCode = 1;
});
