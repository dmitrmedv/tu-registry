import { Router } from 'express';
import { requireRole } from '../../middlewares/authenticate';
import * as controller from './agreement.controller';

/**
 * Mounted under /applications/:id/agreements, after the applications router's requireAuth.
 * Department and annulment rules are checked in the service, like for the other documents.
 */
export const agreementRouter = Router({ mergeParams: true });

agreementRouter.get('/', controller.list);
agreementRouter.post('/', controller.create);
agreementRouter.patch('/:aid', controller.update);
agreementRouter.post('/:aid/cancel', controller.cancel);
agreementRouter.delete('/:aid', requireRole('ADMIN'), controller.remove);
