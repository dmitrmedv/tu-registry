import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/authenticate';
import * as controller from './designOrganization.controller';

export const designOrganizationRouter = Router();

// The project's form chooses from the list: any signed-in user.
designOrganizationRouter.get('/', requireAuth, controller.list);

// The register is changed by an admin only (agreed 2026-12-12).
designOrganizationRouter.use(requireAuth, requireRole('ADMIN'));
designOrganizationRouter.post('/', controller.create);
designOrganizationRouter.patch('/:id', controller.update);
