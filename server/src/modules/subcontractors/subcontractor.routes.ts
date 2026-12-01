import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/authenticate';
import * as controller from './subcontractor.controller';

export const subcontractorRouter = Router();

// The subcontract's form chooses from the list: any signed-in user.
subcontractorRouter.get('/', requireAuth, controller.list);

// The register is changed by an admin only (agreed 2026-12-01).
subcontractorRouter.use(requireAuth, requireRole('ADMIN'));
subcontractorRouter.post('/', controller.create);
subcontractorRouter.patch('/:id', controller.update);
