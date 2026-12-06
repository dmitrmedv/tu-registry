import { Router } from 'express';
import { requireRole } from '../../middlewares/authenticate';
import * as controller from './installation.controller';

/**
 * Mounted under /applications/:id/installations. Department and annulment rules are checked in
 * the service, like for the other documents of the application.
 */
export const installationRouter = Router({ mergeParams: true });

installationRouter.get('/', controller.list);
installationRouter.post('/', controller.create);
installationRouter.patch('/:iid', controller.update);
installationRouter.post('/:iid/cancel', controller.cancel);
installationRouter.post('/:iid/restore', requireRole('ADMIN'), controller.restore);
installationRouter.delete('/:iid', requireRole('ADMIN'), controller.remove);
