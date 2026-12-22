import { updateSupplierSchema } from '@tu-registry/shared';
import type { RequestHandler } from 'express';
import { parseRequest } from '../../utils/parseRequest';
import { requestContext } from '../audit/audit.service';
import * as supplierService from './supplier.service';

export const get: RequestHandler = async (_req, res) => {
  res.json(await supplierService.getSupplier());
};

export const update: RequestHandler = async (req, res) => {
  const { body } = parseRequest(req, { body: updateSupplierSchema });
  res.json(await supplierService.updateSupplier(body, req.user!, requestContext(req)));
};
