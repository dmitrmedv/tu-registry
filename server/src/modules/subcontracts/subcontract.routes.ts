import { Router } from 'express';
import { requireRole } from '../../middlewares/authenticate';
import * as controller from './subcontract.controller';

/**
 * Mounted under /applications/:id/subcontracts. Department and annulment rules are checked in
 * the service, like for the other documents of the application.
 */
export const subcontractRouter = Router({ mergeParams: true });

subcontractRouter.get('/', controller.list);
subcontractRouter.get('/draft', controller.draft);
subcontractRouter.post('/', controller.create);
subcontractRouter.patch('/:sid', controller.update);
subcontractRouter.post('/:sid/cancel', controller.cancel);
subcontractRouter.post('/:sid/restore', requireRole('ADMIN'), controller.restore);
subcontractRouter.delete('/:sid', requireRole('ADMIN'), controller.remove);
// Access is checked before the file is read, so a refusal costs no upload.
subcontractRouter.put(
  '/:sid/files/:kind',
  controller.checkFileEditable,
  controller.receiveFile,
  controller.uploadFile,
);
subcontractRouter.get('/:sid/files/:kind', controller.downloadFile);
subcontractRouter.delete('/:sid/files/:kind', controller.removeFile);
