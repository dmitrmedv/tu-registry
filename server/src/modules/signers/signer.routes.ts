import { Router } from 'express';
import { requireAuth, requireSignerRights } from '../../middlewares/authenticate';
import * as controller from './signer.controller';

export const signerRouter = Router();

// The documents' forms choose from the list: any signed-in user, their department's signers.
signerRouter.get('/', requireAuth, controller.list);

// An admin changes every department's signers, an allowed user their own (agreed 2026-12-01).
signerRouter.use(requireAuth, requireSignerRights);
signerRouter.post('/', controller.create);
signerRouter.patch('/:id', controller.update);
