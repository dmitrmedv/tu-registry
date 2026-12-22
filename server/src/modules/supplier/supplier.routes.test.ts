import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { type ApiSession, signedInWithAuth } from '../../test/applications';
import { useTestDb } from '../../test/db';
import { AuditLog } from '../audit/auditLog.model';
import { ensureInitialSupplier } from './supplier.service';

const app = createApp();
const SUPPLIER = '/api/v1/supplier';

const details = {
  name: 'АКЦІОНЕРНЕ ТОВАРИСТВО "ОДЕСАГАЗ"',
  iban: 'UA94 3281 6800 0000 0026 0081 2161 4',
  bank: 'ПАТ "МТБ БАНК"',
  edrpou: '03351208',
  taxNumber: '033512015015',
  address: 'м. Одеса, вул. Одарія, 1',
};

describe('supplier details API', () => {
  useTestDb();

  let admin: ApiSession;
  let user: ApiSession;

  beforeEach(async () => {
    admin = await signedInWithAuth(app, { login: 'boss', role: 'ADMIN' });
    user = await signedInWithAuth(app, { login: 'olena' });
  });

  const put = (body: Record<string, unknown>, who = admin) =>
    request(app).put(SUPPLIER).set(who.auth).send(body);

  it('starts empty, then an admin enters the details; everyone reads them', async () => {
    expect((await request(app).get(SUPPLIER).set(user.auth)).body).toEqual({
      details: null,
      version: 0,
      updatedAt: null,
    });
    const saved = await put({ ...details, version: 0 });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({
      details: { ...details, iban: 'UA943281680000000026008121614' },
      version: 1,
    });
    expect((await request(app).get(SUPPLIER).set(user.auth)).body).toEqual(saved.body);

    const changed = await put({ ...details, bank: 'АТ "ОЩАДБАНК"', version: 1 });
    expect(changed.body.version).toBe(2);
    const audit = await AuditLog.find({ action: 'SUPPLIER_UPDATED' }).sort({ createdAt: 1 }).lean();
    expect(audit).toHaveLength(2);
    expect(audit[1]).toMatchObject({
      actor: expect.anything(),
      entityType: 'Supplier',
      details: { changes: [{ field: 'bank', from: 'ПАТ "МТБ БАНК"', to: 'АТ "ОЩАДБАНК"' }] },
    });
  });

  it('refuses a user who is not an admin, a stale version and bad details', async () => {
    expect((await put({ ...details, version: 0 }, user)).status).toBe(403);
    expect((await request(app).get(SUPPLIER)).status).toBe(401);

    await put({ ...details, version: 0 });
    expect((await put({ ...details, bank: 'Інший', version: 0 })).status).toBe(409);

    const bad = await put({
      ...details,
      iban: 'UA943281680000000026008121615',
      edrpou: '123',
      version: 1,
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.fieldErrors).toMatchObject({
      iban: [expect.stringContaining('контрольною сумою')],
      edrpou: ['Код ЄДРПОУ: 8 цифр'],
    });
  });

  it('puts the initial details into an empty record only', async () => {
    expect(await ensureInitialSupplier()).toBe(true);
    expect(await ensureInitialSupplier()).toBe(false);
    const first = (await request(app).get(SUPPLIER).set(user.auth)).body;
    expect(first.details.iban).toBe('UA943281680000000026008121614');
    await put({ ...details, bank: 'Інший', version: first.version });
    expect(await ensureInitialSupplier()).toBe(false);
    expect((await request(app).get(SUPPLIER).set(user.auth)).body.details.bank).toBe('Інший');
  });
});
