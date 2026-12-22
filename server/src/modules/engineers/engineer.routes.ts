import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/authenticate';
import * as controller from './engineer.controller';

export const engineerRouter = Router();

// Forms of technical conditions and responses need the list: any signed-in user (scoped).
engineerRouter.get('/', requireAuth, controller.list);

// The head of the ВТВ keeps the directory too, links accounts included (2026-12-19).
engineerRouter.use(requireAuth, requireRole('ADMIN', 'VTV_HEAD'));
engineerRouter.get('/linkable-users', controller.linkableUsers);
engineerRouter.post('/', controller.create);
engineerRouter.patch('/:id', controller.update);
