import { createSignerSchema, signerListQuerySchema, updateSignerSchema } from '@tu-registry/shared';
import type { RequestHandler } from 'express';
import { idParamsSchema, parseRequest } from '../../utils/parseRequest';
import { requestContext } from '../audit/audit.service';
import * as service from './signer.service';

export const list: RequestHandler = async (req, res) => {
  const { query } = parseRequest(req, { query: signerListQuerySchema });
  res.json(await service.listSigners(query, req.user!));
};

export const create: RequestHandler = async (req, res) => {
  const { body } = parseRequest(req, { body: createSignerSchema });
  res.status(201).json(await service.createSigner(body, req.user!, requestContext(req)));
};

export const update: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, { params: idParamsSchema, body: updateSignerSchema });
  res.json(await service.updateSigner(params.id, body, req.user!, requestContext(req)));
};
