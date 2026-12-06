import { Router } from 'express';
import { requireRole } from '../../middlewares/authenticate';
import { uploadScan } from '../../middlewares/upload';
import * as controller from './tieIn.controller';

/**
 * Mounted under /applications/:id/tie-ins. Department and annulment rules are checked in the
 * service, like for the other documents of the application.
 */
export const tieInRouter = Router({ mergeParams: true });

tieInRouter.get('/', controller.list);
tieInRouter.post('/', controller.create);
tieInRouter.patch('/:tid', controller.update);
tieInRouter.post('/:tid/cancel', controller.cancel);
tieInRouter.post('/:tid/restore', requireRole('ADMIN'), controller.restore);
tieInRouter.delete('/:tid', requireRole('ADMIN'), controller.remove);
// Access is checked before the file is read, so a refusal costs no upload. All are PDF.
tieInRouter.put(
  '/:tid/files/:kind',
  controller.checkFileEditable,
  uploadScan,
  controller.uploadFile,
);
tieInRouter.get('/:tid/files/:kind', controller.downloadFile);
tieInRouter.delete('/:tid/files/:kind', controller.removeFile);
