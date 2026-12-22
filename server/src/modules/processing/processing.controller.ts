import { vtvBoardQuerySchema } from '@tu-registry/shared';
import type { RequestHandler } from 'express';
import { idParamsSchema, parseRequest } from '../../utils/parseRequest';
import { getProcessing } from './processing.service';
import { getVtvBoard } from './vtvBoard.service';
import { getWorkload } from './workload.service';

export const show: RequestHandler = async (req, res) => {
  const { params } = parseRequest(req, { params: idParamsSchema });
  res.json(await getProcessing(params.id, req.user!));
};

/** The ВТВ's trackers for the signed-in user (2026-12-19). */
export const workload: RequestHandler = async (req, res) => {
  res.json(await getWorkload(req.user!));
};

/** The head of the ВТВ's dashboard (2026-12-19). */
export const vtvBoard: RequestHandler = async (req, res) => {
  const { query } = parseRequest(req, { query: vtvBoardQuerySchema });
  res.json(await getVtvBoard(req.user!, query.year));
};
