import {
  cancelDocumentSchema,
  clarificationDueQuerySchema,
  createResponseSchema,
  deleteDocumentQuerySchema,
  documentScanQuerySchema,
  nextResponseNumberQuerySchema,
  restoreDocumentSchema,
  updateResponseSchema,
} from '@tu-registry/shared';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import { ApiError } from '../../utils/ApiError';
import { idParamsSchema, parseRequest } from '../../utils/parseRequest';
import { requestContext } from '../audit/audit.service';
import { sendScanFile } from '../scans/sendScan';
import * as scanService from './response.scan.service';
import * as responseService from './response.service';

/** `:id` is the application, `:rid` its response. */
const responseParamsSchema = idParamsSchema.extend({
  rid: z.string().regex(/^[a-f\d]{24}$/i, 'Некоректний ідентифікатор'),
});

export const list: RequestHandler = async (req, res) => {
  const { params } = parseRequest(req, { params: idParamsSchema });
  res.json(await responseService.listResponses(params.id, req.user!));
};

export const nextNumber: RequestHandler = async (req, res) => {
  const { params, query } = parseRequest(req, {
    params: idParamsSchema,
    query: nextResponseNumberQuerySchema,
  });
  res.json(await responseService.nextResponseNumber(params.id, query.date, req.user!));
};

export const create: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, {
    params: idParamsSchema,
    body: createResponseSchema,
  });
  res
    .status(201)
    .json(await responseService.createResponse(params.id, body, req.user!, requestContext(req)));
};

export const update: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, {
    params: responseParamsSchema,
    body: updateResponseSchema,
  });
  res.json(
    await responseService.updateResponse(
      params.id,
      params.rid,
      body,
      req.user!,
      requestContext(req),
    ),
  );
};

export const clarificationDue: RequestHandler = async (req, res) => {
  const { params, query } = parseRequest(req, {
    params: responseParamsSchema,
    query: clarificationDueQuerySchema,
  });
  res.json(await responseService.clarificationDue(params.id, params.rid, query.date, req.user!));
};

export const cancelClarification: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, {
    params: responseParamsSchema,
    body: cancelDocumentSchema,
  });
  res.json(
    await responseService.cancelClarification(
      params.id,
      params.rid,
      body,
      req.user!,
      requestContext(req),
    ),
  );
};

export const cancel: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, {
    params: responseParamsSchema,
    body: cancelDocumentSchema,
  });
  res.json(
    await responseService.cancelResponse(
      params.id,
      params.rid,
      body,
      req.user!,
      requestContext(req),
    ),
  );
};

export const restore: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, {
    params: responseParamsSchema,
    body: restoreDocumentSchema,
  });
  res.json(
    await responseService.restoreResponse(
      params.id,
      params.rid,
      body.version,
      req.user!,
      requestContext(req),
    ),
  );
};

export const remove: RequestHandler = async (req, res) => {
  const { params, query } = parseRequest(req, {
    params: responseParamsSchema,
    query: deleteDocumentQuerySchema,
  });
  await responseService.deleteResponse(
    params.id,
    params.rid,
    query.version,
    req.user!,
    requestContext(req),
  );
  res.status(204).end();
};

export const checkScanEditable: RequestHandler = async (req, _res, next) => {
  const { params } = parseRequest(req, { params: responseParamsSchema });
  await scanService.assertResponseScanEditable(params.id, params.rid, req.user!);
  next();
};

export const uploadScan: RequestHandler = async (req, res) => {
  const { params } = parseRequest(req, { params: responseParamsSchema });
  if (!req.file) throw ApiError.badRequest('Оберіть PDF-файл');
  res.json(
    await scanService.attachResponseScan(
      params.id,
      params.rid,
      req.file,
      req.user!,
      requestContext(req),
    ),
  );
};

export const removeScan: RequestHandler = async (req, res) => {
  const { params } = parseRequest(req, { params: responseParamsSchema });
  res.json(
    await scanService.removeResponseScan(params.id, params.rid, req.user!, requestContext(req)),
  );
};

export const downloadScan: RequestHandler = async (req, res, next) => {
  const { params, query } = parseRequest(req, {
    params: responseParamsSchema,
    query: documentScanQuerySchema,
  });
  sendScanFile(
    res,
    next,
    await scanService.responseScanFile(params.id, params.rid, query.file, req.user!),
  );
};

/** The response's Word document (2026-12-26), optional: added, replaced or removed. */
export const uploadDocument: RequestHandler = async (req, res) => {
  const { params } = parseRequest(req, { params: responseParamsSchema });
  if (!req.file) throw ApiError.badRequest('Оберіть файл .docx');
  res.json(
    await scanService.attachResponseDocument(
      params.id,
      params.rid,
      req.file,
      req.user!,
      requestContext(req),
    ),
  );
};

export const downloadDocument: RequestHandler = async (req, res, next) => {
  const { params } = parseRequest(req, { params: responseParamsSchema });
  sendScanFile(res, next, await scanService.responseDocumentFile(params.id, params.rid, req.user!));
};

export const removeDocument: RequestHandler = async (req, res) => {
  const { params } = parseRequest(req, { params: responseParamsSchema });
  res.json(
    await scanService.removeResponseDocument(params.id, params.rid, req.user!, requestContext(req)),
  );
};
