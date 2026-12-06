import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/authenticate';
import * as controller from './supervisor.controller';

export const supervisorRouter = Router();

// The installation's form chooses from the list: any signed-in user.
supervisorRouter.get('/', requireAuth, controller.list);

// The register is changed by an admin only (agreed 2026-12-02).
supervisorRouter.use(requireAuth, requireRole('ADMIN'));
supervisorRouter.post('/', controller.create);
supervisorRouter.patch('/:id', controller.update);

/** The installation organizations (2026-12-02): read by any signed-in user, changed by an admin. */
export const installationOrganizationRouter = Router();
installationOrganizationRouter.get('/', requireAuth, controller.listOrganizations);
installationOrganizationRouter.use(requireAuth, requireRole('ADMIN'));
installationOrganizationRouter.post('/', controller.createOrganization);
installationOrganizationRouter.patch('/:id', controller.updateOrganization);
