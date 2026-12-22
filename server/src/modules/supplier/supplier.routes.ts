import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/authenticate';
import * as controller from './supplier.controller';

/** Everyone reads the details (the bills show them); only an admin changes them. */
export const supplierRouter = Router();

supplierRouter.get('/', requireAuth, controller.get);
supplierRouter.put('/', requireAuth, requireRole('ADMIN'), controller.update);
