import { Router } from 'express';
import * as controller from './tuPayment.controller';

/**
 * Mounted under /applications/:id/technical-conditions/:tid/payment. Department, annulment
 * and cancelled-TU rules, and who may do what, are checked in the service.
 */
export const tuPaymentRouter = Router({ mergeParams: true });

tuPaymentRouter.put('/', controller.save);
tuPaymentRouter.delete('/', controller.remove);
tuPaymentRouter.get('/next-contract-number', controller.nextContractNumber);
// «Сформувати рахунок» (2026-12-20): the bill on payment with the QR code.
tuPaymentRouter.post('/issue', controller.issue);
// Access is checked before the file is read, so a refusal costs no upload.
tuPaymentRouter.put(
  '/scans/:kind',
  controller.checkScanEditable,
  controller.receiveFile,
  controller.uploadScan,
);
tuPaymentRouter.get('/scans/:kind', controller.downloadScan);
tuPaymentRouter.delete('/scans/:kind', controller.removeScan);
