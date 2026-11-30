import {
  BILL_SCAN_KINDS,
  cancelDocumentSchema,
  createBillSchema,
  deleteDocumentQuerySchema,
  restoreDocumentSchema,
  updateBillSchema,
} from '@tu-registry/shared';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import { ApiError } from '../../utils/ApiError';
import { idParamsSchema, parseRequest } from '../../utils/parseRequest';
import { requestContext } from '../audit/audit.service';
import { sendScanFile } from '../scans/sendScan';
import * as scans from './bill.scan.service';
import * as service from './bill.service';

/** `:id` is the application, `:bid` its bill, `:key` a line of it (URL-encoded). */
const paramsSchema = idParamsSchema.extend({
  bid: z.string().regex(/^[a-f\d]{24}$/i, 'Некоректний ідентифікатор'),
});
const lineParamsSchema = paramsSchema.extend({
  key: z.string().min(1, 'Невідомий рядок рахунку').max(400, 'Невідомий рядок рахунку'),
  kind: z.enum(BILL_SCAN_KINDS, { error: 'Невідомий вид скану' }),
});

export const list: RequestHandler = async (req, res) => {
  const { params } = parseRequest(req, { params: idParamsSchema });
  res.json(await service.listBills(params.id, req.user!));
};

export const create: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, { params: idParamsSchema, body: createBillSchema });
  res.status(201).json(await service.createBill(params.id, body, req.user!, requestContext(req)));
};

export const update: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, { params: paramsSchema, body: updateBillSchema });
  res.json(await service.updateBill(params.id, params.bid, body, req.user!, requestContext(req)));
};

export const cancel: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, { params: paramsSchema, body: cancelDocumentSchema });
  res.json(await service.cancelBill(params.id, params.bid, body, req.user!, requestContext(req)));
};

export const restore: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, {
    params: paramsSchema,
    body: restoreDocumentSchema,
  });
  res.json(
    await service.restoreBill(params.id, params.bid, body.version, req.user!, requestContext(req)),
  );
};

export const remove: RequestHandler = async (req, res) => {
  const { params, query } = parseRequest(req, {
    params: paramsSchema,
    query: deleteDocumentQuerySchema,
  });
  await service.deleteBill(params.id, params.bid, query.version, req.user!, requestContext(req));
  res.status(204).end();
};

export const checkScanEditable: RequestHandler = async (req, _res, next) => {
  const { params } = parseRequest(req, { params: lineParamsSchema });
  await scans.assertScanEditable(params.id, params.bid, params.key, req.user!);
  next();
};

export const uploadScan: RequestHandler = async (req, res) => {
  const { params } = parseRequest(req, { params: lineParamsSchema });
  if (!req.file) throw ApiError.badRequest('Оберіть PDF-файл');
  res.json(
    await scans.attachBillScan(
      params.id,
      params.bid,
      params.key,
      params.kind,
      req.file,
      req.user!,
      requestContext(req),
    ),
  );
};

export const removeScan: RequestHandler = async (req, res) => {
  const { params } = parseRequest(req, { params: lineParamsSchema });
  res.json(
    await scans.removeBillScan(
      params.id,
      params.bid,
      params.key,
      params.kind,
      req.user!,
      requestContext(req),
    ),
  );
};

export const downloadScan: RequestHandler = async (req, res, next) => {
  const { params } = parseRequest(req, { params: lineParamsSchema });
  sendScanFile(
    res,
    next,
    await scans.billScan(params.id, params.bid, params.key, params.kind, req.user!),
  );
};
