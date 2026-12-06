import {
  cancelDocumentSchema,
  createInstallationSchema,
  deleteDocumentQuerySchema,
  restoreDocumentSchema,
  updateInstallationSchema,
} from '@tu-registry/shared';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import { idParamsSchema, parseRequest } from '../../utils/parseRequest';
import { requestContext } from '../audit/audit.service';
import * as service from './installation.service';

/** `:id` is the application, `:iid` its installation. */
const paramsSchema = idParamsSchema.extend({
  iid: z.string().regex(/^[a-f\d]{24}$/i, 'Некоректний ідентифікатор'),
});

export const list: RequestHandler = async (req, res) => {
  const { params } = parseRequest(req, { params: idParamsSchema });
  res.json(await service.listInstallations(params.id, req.user!));
};

export const create: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, {
    params: idParamsSchema,
    body: createInstallationSchema,
  });
  res
    .status(201)
    .json(await service.createInstallation(params.id, body, req.user!, requestContext(req)));
};

export const update: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, {
    params: paramsSchema,
    body: updateInstallationSchema,
  });
  res.json(
    await service.updateInstallation(params.id, params.iid, body, req.user!, requestContext(req)),
  );
};

export const cancel: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, { params: paramsSchema, body: cancelDocumentSchema });
  res.json(
    await service.cancelInstallation(params.id, params.iid, body, req.user!, requestContext(req)),
  );
};

export const restore: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, { params: paramsSchema, body: restoreDocumentSchema });
  res.json(
    await service.restoreInstallation(
      params.id,
      params.iid,
      body.version,
      req.user!,
      requestContext(req),
    ),
  );
};

export const remove: RequestHandler = async (req, res) => {
  const { params, query } = parseRequest(req, {
    params: paramsSchema,
    query: deleteDocumentQuerySchema,
  });
  await service.deleteInstallation(
    params.id,
    params.iid,
    query.version,
    req.user!,
    requestContext(req),
  );
  res.status(204).end();
};
