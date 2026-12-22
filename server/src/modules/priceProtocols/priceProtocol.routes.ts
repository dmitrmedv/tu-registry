import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/authenticate';
import * as controller from './priceProtocol.controller';

export const priceProtocolRouter = Router();

// The form of the conditions chooses from the protocol in force: any signed-in user.
priceProtocolRouter.get('/in-force', requireAuth, controller.inForce);

// The protocols are changed by an admin only (agreed 2026-12-21).
priceProtocolRouter.use(requireAuth, requireRole('ADMIN'));
priceProtocolRouter.get('/', controller.list);
priceProtocolRouter.post('/', controller.create);
priceProtocolRouter.put('/:id', controller.update);
priceProtocolRouter.delete('/:id', controller.remove);
