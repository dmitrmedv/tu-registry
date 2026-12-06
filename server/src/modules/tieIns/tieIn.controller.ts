import {
  cancelDocumentSchema,
  createTieInSchema,
  deleteDocumentQuerySchema,
  restoreDocumentSchema,
  TIE_IN_FILE_KINDS,
  updateTieInSchema,
} from '@tu-registry/shared';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import { ApiError } from '../../utils/ApiError';
import { idParamsSchema, parseRequest } from '../../utils/parseRequest';
import { requestContext } from '../audit/audit.service';
import { sendScanFile } from '../scans/sendScan';
import * as files from './tieIn.file.service';
import * as service from './tieIn.service';

/** `:id` is the application, `:tid` its tie-in. */
const paramsSchema = idParamsSchema.extend({
  tid: z.string().regex(/^[a-f\d]{24}$/i, 'Некоректний ідентифікатор'),
});
const fileParamsSchema = paramsSchema.extend({
  kind: z.enum(TIE_IN_FILE_KINDS, 'Невідомий вид файлу'),
});

export const list: RequestHandler = async (req, res) => {
  const { params } = parseRequest(req, { params: idParamsSchema });
  res.json(await service.listTieIns(params.id, req.user!));
};

export const create: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, { params: idParamsSchema, body: createTieInSchema });
  res.status(201).json(await service.createTieIn(params.id, body, req.user!, requestContext(req)));
};

export const update: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, { params: paramsSchema, body: updateTieInSchema });
  res.json(await service.updateTieIn(params.id, params.tid, body, req.user!, requestContext(req)));
};

export const cancel: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, { params: paramsSchema, body: cancelDocumentSchema });
  res.json(await service.cancelTieIn(params.id, params.tid, body, req.user!, requestContext(req)));
};

export const restore: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, { params: paramsSchema, body: restoreDocumentSchema });
  res.json(
    await service.restoreTieIn(params.id, params.tid, body.version, req.user!, requestContext(req)),
  );
};

export const remove: RequestHandler = async (req, res) => {
  const { params, query } = parseRequest(req, {
    params: paramsSchema,
    query: deleteDocumentQuerySchema,
  });
  await service.deleteTieIn(params.id, params.tid, query.version, req.user!, requestContext(req));
  res.status(204).end();
};

export const checkFileEditable: RequestHandler = async (req, _res, next) => {
  const { params } = parseRequest(req, { params: fileParamsSchema });
  await files.assertFileEditable(params.id, params.tid, params.kind, req.user!);
  next();
};

export const uploadFile: RequestHandler = async (req, res) => {
  const { params } = parseRequest(req, { params: fileParamsSchema });
  if (!req.file) throw ApiError.badRequest('Оберіть PDF-файл');
  res.json(
    await files.attachTieInFile(
      params.id,
      params.tid,
      params.kind,
      req.file,
      req.user!,
      requestContext(req),
    ),
  );
};

export const removeFile: RequestHandler = async (req, res) => {
  const { params } = parseRequest(req, { params: fileParamsSchema });
  res.json(
    await files.removeTieInFile(params.id, params.tid, params.kind, req.user!, requestContext(req)),
  );
};

export const downloadFile: RequestHandler = async (req, res, next) => {
  const { params } = parseRequest(req, { params: fileParamsSchema });
  sendScanFile(res, next, await files.tieInFile(params.id, params.tid, params.kind, req.user!));
};
