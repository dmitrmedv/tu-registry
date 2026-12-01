import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { type ApiSession, signedInWithAuth } from '../../test/applications';
import { useTestDb } from '../../test/db';
import { AuditLog } from '../audit/auditLog.model';

const app = createApp();
const URL = '/api/v1/subcontractors';

const SPEC = {
  name: 'ТОВ «Аккорд-Строй»',
  vatPayer: true,
  director: 'Хаджиоглов І.Л.',
  directorGenitive: 'Хаджиоглова І.Л.',
  address: '65005, Одеська область, м. Одеса,\nвул. Болгарська, 80-А',
  iban: 'UA543281680000000026006178551',
  bank: 'ПАТ «МТБ БАНК» м. Чорноморськ',
  mfo: '328168',
  edrpou: '39922054',
};

describe('subcontractors API (2026-12-01)', () => {
  useTestDb();

  let admin: ApiSession;
  let user: ApiSession;

  beforeEach(async () => {
    admin = await signedInWithAuth(app, { login: 'boss', role: 'ADMIN' });
    user = await signedInWithAuth(app, { login: 'odesa' });
  });

  const create = (body: Record<string, unknown>, who = admin) =>
    request(app).post(URL).set(who.auth).send(body);

  it('lets an admin keep the register; a user only reads it', async () => {
    const res = await create(SPEC);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: expect.any(String), ...SPEC, isActive: true });
    expect((await create(SPEC, user)).status).toBe(403);
    expect(
      (await request(app).patch(`${URL}/${res.body.id}`).set(user.auth).send({ bank: 'x' })).status,
    ).toBe(403);

    const list = await request(app).get(URL).set(user.auth);
    expect(list.body).toHaveLength(1);
    const journal = await request(app)
      .get('/api/v1/audit')
      .query({ action: 'SUBCONTRACTOR_CREATED' })
      .set(admin.auth);
    expect(journal.body.data[0]).toMatchObject({
      action: 'SUBCONTRACTOR_CREATED',
      entityType: 'Subcontractor',
      entityLabel: SPEC.name,
    });
  });

  it('requires the name, the VAT status and the director; the rest may be blank', async () => {
    const res = await create({ name: ' ', director: 'Сербул С.В.' });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.details.fieldErrors).sort()).toEqual([
      'directorGenitive',
      'name',
      'vatPayer',
    ]);
    const bare = await create({
      name: 'ПП "Теплогазмонтаж"',
      vatPayer: false,
      director: 'Сербул С.В.',
      directorGenitive: 'Сербула С.В.',
      iban: '',
    });
    expect(bare.body).toMatchObject({ vatPayer: false, iban: null, address: null });
  });

  it('keeps one name once; deactivates instead of deleting', async () => {
    const { body } = await create(SPEC);
    const twice = await create({ ...SPEC, name: 'тов «аккорд-строй»' });
    expect(twice.status).toBe(409);
    expect(twice.body.error.details.fieldErrors.name).toEqual([
      'Субпідрядник з такою назвою вже є',
    ]);

    const off = await request(app)
      .patch(`${URL}/${body.id}`)
      .set(admin.auth)
      .send({ isActive: false });
    expect(off.body.isActive).toBe(false);
    expect(await AuditLog.exists({ action: 'SUBCONTRACTOR_DEACTIVATED' })).toBeTruthy();
    expect((await request(app).get(URL).query({ active: 'true' }).set(user.auth)).body).toEqual([]);

    const renamed = await request(app)
      .patch(`${URL}/${body.id}`)
      .set(admin.auth)
      .send({ vatPayer: false });
    expect(renamed.body.vatPayer).toBe(false);
    expect(
      (await AuditLog.findOne({ action: 'SUBCONTRACTOR_UPDATED' }).lean())!.details,
    ).toMatchObject({ changes: [{ field: 'vatPayer', from: true, to: false }] });
  });
});
