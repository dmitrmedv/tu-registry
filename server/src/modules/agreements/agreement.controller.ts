import {
  cancelDocumentSchema,
  createAgreementSchema,
  deleteDocumentQuerySchema,
  updateAgreementSchema,
} from '@tu-registry/shared';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import { idParamsSchema, parseRequest } from '../../utils/parseRequest';
import { requestContext } from '../audit/audit.service';
import * as service from './agreement.service';

/** `:id` is the application, `:aid` its additional agreement. */
const paramsSchema = idParamsSchema.extend({
  aid: z.string().regex(/^[a-f\d]{24}$/i, 'Некоректний ідентифікатор'),
});

export const list: RequestHandler = async (req, res) => {
  const { params } = parseRequest(req, { params: idParamsSchema });
  res.json(await service.listAgreements(params.id, req.user!));
};

export const create: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, {
    params: idParamsSchema,
    body: createAgreementSchema,
  });
  res
    .status(201)
    .json(await service.createAgreement(params.id, body, req.user!, requestContext(req)));
};

export const update: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, { params: paramsSchema, body: updateAgreementSchema });
  res.json(
    await service.updateAgreement(params.id, params.aid, body, req.user!, requestContext(req)),
  );
};

export const cancel: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, { params: paramsSchema, body: cancelDocumentSchema });
  res.json(
    await service.cancelAgreement(params.id, params.aid, body, req.user!, requestContext(req)),
  );
};

export const remove: RequestHandler = async (req, res) => {
  const { params, query } = parseRequest(req, {
    params: paramsSchema,
    query: deleteDocumentQuerySchema,
  });
  await service.deleteAgreement(
    params.id,
    params.aid,
    query.version,
    req.user!,
    requestContext(req),
  );
  res.status(204).end();
};
