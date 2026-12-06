import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { type ApiSession, signedInWithAuth } from '../../test/applications';
import { useTestDb } from '../../test/db';
import { AuditLog } from '../audit/auditLog.model';
import { Department } from '../departments/department.model';
import { Signer } from './signer.model';
import { moveDepartmentSignersToRegister } from './signer.migration';

const app = createApp();
const SIGNERS = '/api/v1/signers';

const signer = (fields: Record<string, unknown> = {}) => ({
  department: 'ODESA',
  person: 'технічного директора Ладиги М.В.',
  basis: 'довіреності №188 від «25» грудня 2025 року',
  position: 'Технічний директор\nАТ «Одесагаз»',
  name: 'М.В. Ладига',
  city: 'м. Одеса',
  documents: ['AGREEMENT', 'SUBCONTRACT'],
  defaultFor: ['AGREEMENT', 'SUBCONTRACT'],
  ...fields,
});

describe('the register of signers (2026-12-01)', () => {
  useTestDb();

  let admin: ApiSession;
  let responsible: ApiSession;
  let plain: ApiSession;

  beforeEach(async () => {
    admin = await signedInWithAuth(app, { login: 'boss', role: 'ADMIN' });
    responsible = await signedInWithAuth(app, { login: 'resp', canManageSigners: true });
    plain = await signedInWithAuth(app, { login: 'plain' });
  });

  it('keeps one default per department and kind of document', async () => {
    const first = await request(app).post(SIGNERS).set(admin.auth).send(signer());
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ name: 'М.В. Ладига', isActive: true });

    const second = await request(app)
      .post(SIGNERS)
      .set(admin.auth)
      .send(signer({ name: 'О.О. Іваненко', defaultFor: ['SUBCONTRACT'] }));
    expect(second.status).toBe(201);
    const list = (await request(app).get(SIGNERS).query({ department: 'ODESA' }).set(admin.auth))
      .body as { name: string; defaultFor: string[] }[];
    expect(list.map((row) => [row.name, row.defaultFor])).toEqual([
      ['М.В. Ладига', ['AGREEMENT']],
      ['О.О. Іваненко', ['SUBCONTRACT']],
    ]);

    // Another department's default is its own.
    const reni = await request(app)
      .post(SIGNERS)
      .set(admin.auth)
      .send(signer({ department: 'RENI', name: 'П.П. Петренко' }));
    expect(reni.body.defaultFor).toEqual(['AGREEMENT', 'SUBCONTRACT']);

    // Deactivated: nobody's default.
    const off = await request(app)
      .patch(`${SIGNERS}/${second.body.id}`)
      .set(admin.auth)
      .send({ isActive: false });
    expect(off.body).toMatchObject({ isActive: false, defaultFor: [] });
    expect(await AuditLog.exists({ action: 'SIGNER_DEACTIVATED' })).toBeTruthy();
  });

  it('lets a responsible user change their own department’s signers only', async () => {
    const own = await request(app).post(SIGNERS).set(responsible.auth).send(signer());
    expect(own.status).toBe(201);
    const changed = await request(app)
      .patch(`${SIGNERS}/${own.body.id}`)
      .set(responsible.auth)
      .send({ basis: 'довіреності №1 від «2» січня 2027 року' });
    expect(changed.body.basis).toBe('довіреності №1 від «2» січня 2027 року');

    const elsewhere = await request(app)
      .post(SIGNERS)
      .set(responsible.auth)
      .send(signer({ department: 'RENI' }));
    expect(elsewhere.status).toBe(403);
    const moved = await request(app)
      .patch(`${SIGNERS}/${own.body.id}`)
      .set(responsible.auth)
      .send({ department: 'RENI' });
    expect(moved.status).toBe(403);

    const reni = await request(app)
      .post(SIGNERS)
      .set(admin.auth)
      .send(signer({ department: 'RENI' }));
    const foreign = await request(app)
      .patch(`${SIGNERS}/${reni.body.id}`)
      .set(responsible.auth)
      .send({ name: 'Х' });
    expect(foreign.status).toBe(404);

    // Seen: their own department's only.
    const seen = (await request(app).get(SIGNERS).query({ department: 'RENI' }).set(plain.auth))
      .body as { department: string }[];
    expect(seen.map((row) => row.department)).toEqual(['ODESA']);
  });

  it('refuses a user without the permission', async () => {
    const refused = await request(app).post(SIGNERS).set(plain.auth).send(signer());
    expect(refused.status).toBe(403);
    expect(await AuditLog.exists({ action: 'ACCESS_DENIED' })).toBeTruthy();
  });

  it('checks the fields: the defaults among the documents signed', async () => {
    const bad = await request(app)
      .post(SIGNERS)
      .set(admin.auth)
      .send(signer({ person: '', documents: ['AGREEMENT'], defaultFor: ['SUBCONTRACT'] }));
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.error.details.fieldErrors).sort()).toEqual([
      'defaultFor',
      'person',
    ]);
  });

  it('moves the departments’ signers into the register once', async () => {
    const agreement = {
      person: 'технічного директора Ладиги М.В.',
      basis: 'довіреності №188',
      position: null,
      name: 'М.В. Ладига',
      city: 'м. Одеса',
    };
    await Department.updateOne(
      { _id: 'ODESA' },
      { signer: agreement, subcontractSigner: { ...agreement, name: 'І.І. Інший' } },
    );
    await Department.updateOne(
      { _id: 'RENI' },
      { signer: agreement, subcontractSigner: agreement },
    );
    expect(await moveDepartmentSignersToRegister()).toBe(3);
    expect(await moveDepartmentSignersToRegister()).toBe(0);
    const rows = await Signer.find().sort({ department: 1, name: 1 }).lean();
    expect(rows.map((row) => [row.department, row.name, row.defaultFor])).toEqual([
      ['ODESA', 'І.І. Інший', ['SUBCONTRACT']],
      ['ODESA', 'М.В. Ладига', ['AGREEMENT']],
      ['RENI', 'М.В. Ладига', ['AGREEMENT', 'SUBCONTRACT']],
    ]);
  });
});
