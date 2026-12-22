import {
  deleteDocumentQuerySchema,
  priceProtocolDateQuerySchema,
  savePriceProtocolSchema,
} from '@tu-registry/shared';
import type { RequestHandler } from 'express';
import { idParamsSchema, parseRequest } from '../../utils/parseRequest';
import { requestContext } from '../audit/audit.service';
import * as service from './priceProtocol.service';

export const list: RequestHandler = async (_req, res) => {
  res.json(await service.listPriceProtocols());
};

export const inForce: RequestHandler = async (req, res) => {
  const { query } = parseRequest(req, { query: priceProtocolDateQuerySchema });
  res.json(await service.priceProtocolInForceDto(query.date));
};

export const create: RequestHandler = async (req, res) => {
  const { body } = parseRequest(req, { body: savePriceProtocolSchema });
  res.status(201).json(await service.createPriceProtocol(body, req.user!, requestContext(req)));
};

export const update: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, {
    params: idParamsSchema,
    body: savePriceProtocolSchema,
  });
  res.json(await service.updatePriceProtocol(params.id, body, req.user!, requestContext(req)));
};

export const remove: RequestHandler = async (req, res) => {
  const { params, query } = parseRequest(req, {
    params: idParamsSchema,
    query: deleteDocumentQuerySchema,
  });
  await service.deletePriceProtocol(params.id, query.version, req.user!, requestContext(req));
  res.status(204).end();
};
