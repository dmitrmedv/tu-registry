import { Router } from 'express';
import { requireRole } from '../../middlewares/authenticate';
import { uploadScan } from '../../middlewares/upload';
import * as controller from './bill.controller';

/**
 * Mounted under /applications/:id/bills, after the applications router's requireAuth.
 * Department and annulment rules are checked in the service, like for the other documents.
 */
export const billRouter = Router({ mergeParams: true });

billRouter.get('/', controller.list);
billRouter.post('/', controller.create);
billRouter.patch('/:bid', controller.update);
billRouter.post('/:bid/cancel', controller.cancel);
billRouter.post('/:bid/restore', requireRole('ADMIN'), controller.restore);
billRouter.delete('/:bid', requireRole('ADMIN'), controller.remove);
// Access is checked before the file is read, so a refusal costs no upload. Scans are PDF.
// `kind`: «scan» — the bill's, «receipt» — the payment receipt's (2026-11-25).
billRouter.put(
  '/:bid/lines/:key/:kind',
  controller.checkScanEditable,
  uploadScan,
  controller.uploadScan,
);
billRouter.get('/:bid/lines/:key/:kind', controller.downloadScan);
billRouter.delete('/:bid/lines/:key/:kind', controller.removeScan);
