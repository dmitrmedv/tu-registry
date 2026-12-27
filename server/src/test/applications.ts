import type { Express } from 'express';
import request from 'supertest';
import { expect } from 'vitest';
import { signedInUser } from './auth';
import { DesignOrganization } from '../modules/designOrganizations/designOrganization.model';

export const APPLICATIONS = '/api/v1/applications';

/** A valid registration body; override what a test cares about. */
export const applicationFields = {
  customer: 'ТОВ «Приклад»',
  customerRepresentative: 'Петренко Іван',
  phone: '0671234567',
  email: 'office@example.ua',
  settlement: 'м. Київ',
  areaType: 'URBAN',
  submissionMethod: 'IN_PERSON',
  gasificationType: 'NEW',
  objectAddress: 'вул. Прикладна, 1',
  objectType: 'DOMESTIC',
  objectCategory: 'RESIDENTIAL_HOUSE',
  projectDeveloper: 'CUSTOMER',
  connectionContractor: 'GRM_OPERATOR',
  meterInstaller: 'GRM_OPERATOR',
  equipmentSupplier: 'CUSTOMER',
};

export type ApiSession = Awaited<ReturnType<typeof signedInWithAuth>>;

/** A signed-in user plus a ready Authorization header. */
export async function signedInWithAuth(
  app: Express,
  options: Parameters<typeof signedInUser>[1] = {},
) {
  const session = await signedInUser(app, options);
  return { ...session, auth: { Authorization: `Bearer ${session.accessToken}` } };
}

export async function registerApplication(
  app: Express,
  who: ApiSession,
  body: Record<string, unknown> = applicationFields,
) {
  const res = await request(app).post(APPLICATIONS).set(who.auth).send(body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as { id: string; version: number; regNumber: string };
}

/**
 * A design organization of the register (2026-12-12), licensed to 2030 unless told otherwise:
 * its id, for a new project. The same name gives the same one.
 */
export async function designOrganizationId(
  name = 'ТОВ «Проєктбуд»',
  licenseValidUntil = '2030-12-31',
) {
  const row = await DesignOrganization.findOneAndUpdate(
    { name },
    { $setOnInsert: { name, licenseValidUntil: new Date(`${licenseValidUntil}T00:00:00.000Z`) } },
    { upsert: true, returnDocument: 'after' },
  ).lean();
  return String(row._id);
}

/**
 * What a non-standard connection's contract asks for besides (2026-12-16): for the tests that
 * make one on their way to something else.
 */
export const NON_STANDARD_CONTRACT_TERMS = {
  customerPerson: 'Франка Івана Яковича',
  customerBasis: 'права власності',
  capacityLocation: 'діючому сталевому розподільчому газопроводі низького тиску',
  connectionLocation: 'діючому газопроводі-вводі низького тиску (підйом із землі)',
  meteringLocation: 'встановити на межі балансової належності',
  projectDeveloper: 'CUSTOMER',
  meterInstaller: 'GRM_OPERATOR',
};

/** What every new response must have besides its number and date (2026-12-26). */
export const RESPONSE_REMARKS = {
  description: 'Уточнити площу будинку',
};

/** What the customer clarified after a response, by phone on `date` (2026-12-27). */
export const clarifiedOn = (date: string) => ({
  clarification: { method: 'ORAL', date, note: 'Замовник уточнив площу телефоном' },
});
