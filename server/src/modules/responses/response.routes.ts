import { Router } from 'express';
import { requireRole } from '../../middlewares/authenticate';
import { uploadDocx, uploadScan } from '../../middlewares/upload';
import * as controller from './response.controller';

/**
 * Mounted under /applications/:id/responses, after the applications router's requireAuth.
 * Department and annulment rules are checked in the service, like the application's own.
 */
export const responseRouter = Router({ mergeParams: true });

responseRouter.get('/', controller.list);
responseRouter.get('/next-number', controller.nextNumber);
responseRouter.post('/', controller.create);
responseRouter.patch('/:rid', controller.update);
responseRouter.get('/:rid/clarification-due', controller.clarificationDue);
responseRouter.post('/:rid/clarification/cancel', controller.cancelClarification);
responseRouter.post('/:rid/cancel', controller.cancel);
responseRouter.post('/:rid/restore', requireRole('ADMIN'), controller.restore);
responseRouter.delete('/:rid', requireRole('ADMIN'), controller.remove);
// Access is checked before the file is read, so a refusal costs no upload.
responseRouter.put('/:rid/scan', controller.checkScanEditable, uploadScan, controller.uploadScan);
responseRouter.get('/:rid/scan', controller.downloadScan);
responseRouter.delete('/:rid/scan', controller.removeScan);
// The response as a Word document (2026-12-26), optional.
responseRouter.put(
  '/:rid/document',
  controller.checkScanEditable,
  uploadDocx,
  controller.uploadDocument,
);
responseRouter.get('/:rid/document', controller.downloadDocument);
responseRouter.delete('/:rid/document', controller.removeDocument);
