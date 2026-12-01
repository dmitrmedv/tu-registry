import { createSubcontractorSchema, updateSubcontractorSchema } from '@tu-registry/shared';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import { idParamsSchema, parseRequest } from '../../utils/parseRequest';
import { requestContext } from '../audit/audit.service';
import * as service from './subcontractor.service';

const listQuerySchema = z.object({
  active: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['true', 'false']).optional()),
});

export const list: RequestHandler = async (req, res) => {
  const { query } = parseRequest(req, { query: listQuerySchema });
  res.json(await service.listSubcontractors(query));
};

export const create: RequestHandler = async (req, res) => {
  const { body } = parseRequest(req, { body: createSubcontractorSchema });
  res.status(201).json(await service.createSubcontractor(body, req.user!, requestContext(req)));
};

export const update: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, {
    params: idParamsSchema,
    body: updateSubcontractorSchema,
  });
  res.json(await service.updateSubcontractor(params.id, body, req.user!, requestContext(req)));
};
