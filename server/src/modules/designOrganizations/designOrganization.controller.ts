import {
  createDesignOrganizationSchema,
  updateDesignOrganizationSchema,
} from '@tu-registry/shared';
import type { RequestHandler } from 'express';
import { idParamsSchema, parseRequest } from '../../utils/parseRequest';
import { requestContext } from '../audit/audit.service';
import * as service from './designOrganization.service';

export const list: RequestHandler = async (_req, res) => {
  res.json(await service.listDesignOrganizations());
};

export const create: RequestHandler = async (req, res) => {
  const { body } = parseRequest(req, { body: createDesignOrganizationSchema });
  res
    .status(201)
    .json(await service.createDesignOrganization(body, req.user!, requestContext(req)));
};

export const update: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, {
    params: idParamsSchema,
    body: updateDesignOrganizationSchema,
  });
  res.json(await service.updateDesignOrganization(params.id, body, req.user!, requestContext(req)));
};
