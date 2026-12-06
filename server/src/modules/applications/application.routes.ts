import { Router } from 'express';
import {
  requireAuth,
  requireRegistrationRights,
  requireRole,
} from '../../middlewares/authenticate';
import { uploadScan } from '../../middlewares/upload';
import * as processingController from '../processing/processing.controller';
import { contractRouter } from '../contracts/contract.routes';
import { estimateRouter } from '../estimates/estimate.routes';
import { invoiceRouter } from '../invoices/invoice.routes';
import { agreementRouter } from '../agreements/agreement.routes';
import { billRouter } from '../bills/bill.routes';
import { projectRouter } from '../projects/project.routes';
import { responseRouter } from '../responses/response.routes';
import { installationRouter } from '../installations/installation.routes';
import { tieInRouter } from '../tieIns/tieIn.routes';
import { subcontractRouter } from '../subcontracts/subcontract.routes';
import { technicalConditionsRouter } from '../technicalConditions/technicalConditions.routes';
import * as controller from './application.controller';

export const applicationRouter = Router();

applicationRouter.use(requireAuth);

applicationRouter.get('/', controller.list);
applicationRouter.get('/next-number', controller.nextNumber);
applicationRouter.post('/', controller.create);
applicationRouter.get('/manual/check', requireRegistrationRights, controller.checkManualNumber);
applicationRouter.post('/manual', requireRegistrationRights, controller.createManual);

// Field- and owner-level rules are checked in the service; restoring and deleting are admin-only.
applicationRouter.get('/:id', controller.getOne);
applicationRouter.patch('/:id', controller.update);
applicationRouter.delete('/:id', requireRole('ADMIN'), controller.remove);
applicationRouter.get('/:id/history', controller.history);
applicationRouter.get('/:id/processing', processingController.show);
// Access is checked before the file is read, so a refusal costs no upload.
applicationRouter.put('/:id/scan', controller.checkScanEditable, uploadScan, controller.uploadScan);
applicationRouter.delete('/:id/scan', controller.deleteScan);
applicationRouter.get('/:id/scan', controller.downloadScan);
applicationRouter.post('/:id/annul', controller.annul);
applicationRouter.post('/:id/restore', requireRole('ADMIN'), controller.restore);
applicationRouter.use('/:id/responses', responseRouter);
applicationRouter.use('/:id/technical-conditions', technicalConditionsRouter);
applicationRouter.use('/:id/contracts', contractRouter);
applicationRouter.use('/:id/projects', projectRouter);
applicationRouter.use('/:id/estimates', estimateRouter);
applicationRouter.use('/:id/invoices', invoiceRouter);
applicationRouter.use('/:id/bills', billRouter);
applicationRouter.use('/:id/agreements', agreementRouter);
applicationRouter.use('/:id/subcontracts', subcontractRouter);
applicationRouter.use('/:id/installations', installationRouter);
applicationRouter.use('/:id/tie-ins', tieInRouter);
