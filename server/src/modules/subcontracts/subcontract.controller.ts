import {
  cancelDocumentSchema,
  createSubcontractSchema,
  deleteDocumentQuerySchema,
  restoreDocumentSchema,
  SUBCONTRACT_FILE_KINDS,
  updateSubcontractSchema,
} from '@tu-registry/shared';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import { uploadImd, uploadScan } from '../../middlewares/upload';
import { ApiError } from '../../utils/ApiError';
import { idParamsSchema, parseRequest } from '../../utils/parseRequest';
import { requestContext } from '../audit/audit.service';
import { sendScanFile } from '../scans/sendScan';
import * as files from './subcontract.file.service';
import * as service from './subcontract.service';

/** `:id` is the application, `:sid` its subcontract. */
const paramsSchema = idParamsSchema.extend({
  sid: z.string().regex(/^[a-f\d]{24}$/i, 'Некоректний ідентифікатор'),
});
const fileParamsSchema = paramsSchema.extend({
  kind: z.enum(SUBCONTRACT_FILE_KINDS, 'Невідомий вид файлу'),
});

export const list: RequestHandler = async (req, res) => {
  const { params } = parseRequest(req, { params: idParamsSchema });
  res.json(await service.listSubcontracts(params.id, req.user!));
};

export const draft: RequestHandler = async (req, res) => {
  const { params } = parseRequest(req, { params: idParamsSchema });
  res.json(await service.subcontractDraft(params.id, req.user!));
};

export const create: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, {
    params: idParamsSchema,
    body: createSubcontractSchema,
  });
  res
    .status(201)
    .json(await service.createSubcontract(params.id, body, req.user!, requestContext(req)));
};

export const update: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, {
    params: paramsSchema,
    body: updateSubcontractSchema,
  });
  res.json(
    await service.updateSubcontract(params.id, params.sid, body, req.user!, requestContext(req)),
  );
};

export const cancel: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, { params: paramsSchema, body: cancelDocumentSchema });
  res.json(
    await service.cancelSubcontract(params.id, params.sid, body, req.user!, requestContext(req)),
  );
};

export const restore: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, { params: paramsSchema, body: restoreDocumentSchema });
  res.json(
    await service.restoreSubcontract(
      params.id,
      params.sid,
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
  await service.deleteSubcontract(
    params.id,
    params.sid,
    query.version,
    req.user!,
    requestContext(req),
  );
  res.status(204).end();
};

export const checkFileEditable: RequestHandler = async (req, _res, next) => {
  const { params } = parseRequest(req, { params: fileParamsSchema });
  await files.assertFileEditable(params.id, params.sid, req.user!);
  next();
};

/** The estimate comes in the "imd" field (up to 50 MB), the scans in "scan". */
export const receiveFile: RequestHandler = (req, res, next) =>
  (req.params.kind === 'estimate' ? uploadImd : uploadScan)(req, res, next);

export const uploadFile: RequestHandler = async (req, res) => {
  const { params } = parseRequest(req, { params: fileParamsSchema });
  if (!req.file) {
    throw ApiError.badRequest(
      params.kind === 'estimate' ? 'Оберіть файл .imd' : 'Оберіть PDF-файл',
    );
  }
  res.json(
    await files.attachSubcontractFile(
      params.id,
      params.sid,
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
    await files.removeSubcontractFile(
      params.id,
      params.sid,
      params.kind,
      req.user!,
      requestContext(req),
    ),
  );
};

export const downloadFile: RequestHandler = async (req, res, next) => {
  const { params } = parseRequest(req, { params: fileParamsSchema });
  sendScanFile(
    res,
    next,
    await files.subcontractFile(params.id, params.sid, params.kind, req.user!),
  );
};
