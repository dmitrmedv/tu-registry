import { Router } from 'express';
import { requireRole } from '../../middlewares/authenticate';
import { uploadDocx, uploadScan } from '../../middlewares/upload';
import { tuPaymentRouter } from '../tuPayments/tuPayment.routes';
import * as controller from './technicalConditions.controller';

/**
 * Mounted under /applications/:id/technical-conditions, after the applications router's
 * requireAuth. Department and annulment rules are checked in the service, like for responses.
 */
export const technicalConditionsRouter = Router({ mergeParams: true });

technicalConditionsRouter.get('/', controller.list);
technicalConditionsRouter.post('/', controller.create);
technicalConditionsRouter.get('/next-number', controller.nextNumber);
technicalConditionsRouter.patch('/:tid', controller.update);
// «Вартість ТУ»: an item of the price protocol (2026-12-21).
technicalConditionsRouter.put('/:tid/price', controller.setPrice);
technicalConditionsRouter.delete('/:tid', requireRole('ADMIN'), controller.remove);
technicalConditionsRouter.post('/:tid/cancel', controller.cancel);
technicalConditionsRouter.post('/:tid/restore', requireRole('ADMIN'), controller.restore);
// Access is checked before the file is read, so a refusal costs no upload.
technicalConditionsRouter.put(
  '/:tid/scan',
  controller.checkScanEditable,
  uploadScan,
  controller.uploadScan,
);
technicalConditionsRouter.get('/:tid/scan', controller.downloadScan);
technicalConditionsRouter.delete('/:tid/scan', controller.removeScan);
// The conditions as a Word document (2026-12-19), optional.
technicalConditionsRouter.put(
  '/:tid/document',
  controller.checkScanEditable,
  uploadDocx,
  controller.uploadDocument,
);
technicalConditionsRouter.get('/:tid/document', controller.downloadDocument);
technicalConditionsRouter.delete('/:tid/document', controller.removeDocument);
technicalConditionsRouter.use('/:tid/payment', tuPaymentRouter);
