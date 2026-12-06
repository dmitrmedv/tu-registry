import {
  createInstallationOrganizationSchema,
  createSupervisorSchema,
  updateInstallationOrganizationSchema,
  updateSupervisorSchema,
} from '@tu-registry/shared';
import type { RequestHandler } from 'express';
import { idParamsSchema, parseRequest } from '../../utils/parseRequest';
import { requestContext } from '../audit/audit.service';
import * as service from './supervisor.service';

export const list: RequestHandler = async (_req, res) => {
  res.json(await service.listSupervisors());
};

export const create: RequestHandler = async (req, res) => {
  const { body } = parseRequest(req, { body: createSupervisorSchema });
  res.status(201).json(await service.createSupervisor(body, req.user!, requestContext(req)));
};

export const update: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, {
    params: idParamsSchema,
    body: updateSupervisorSchema,
  });
  res.json(await service.updateSupervisor(params.id, body, req.user!, requestContext(req)));
};

export const listOrganizations: RequestHandler = async (_req, res) => {
  res.json(await service.listInstallationOrganizations());
};

export const createOrganization: RequestHandler = async (req, res) => {
  const { body } = parseRequest(req, { body: createInstallationOrganizationSchema });
  res
    .status(201)
    .json(await service.createInstallationOrganization(body, req.user!, requestContext(req)));
};

export const updateOrganization: RequestHandler = async (req, res) => {
  const { params, body } = parseRequest(req, {
    params: idParamsSchema,
    body: updateInstallationOrganizationSchema,
  });
  res.json(
    await service.updateInstallationOrganization(params.id, body, req.user!, requestContext(req)),
  );
};
