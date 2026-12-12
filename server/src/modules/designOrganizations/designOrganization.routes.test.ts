import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { type ApiSession, signedInWithAuth } from '../../test/applications';
import { useTestDb } from '../../test/db';
import { AuditLog } from '../audit/auditLog.model';
import { Project } from '../projects/project.model';
import { Subcontractor } from '../subcontractors/subcontractor.model';
import { moveDesignOrganizationsToRegister } from './designOrganization.migration';
import { DesignOrganization } from './designOrganization.model';

const app = createApp();
const URL = '/api/v1/design-organizations';

describe('design organizations API (2026-12-12)', () => {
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
    const spec = { name: 'ТОВ «Проєктбуд»', licenseValidUntil: '2030-12-31' };
    const res = await create(spec);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: expect.any(String), ...spec });
    expect((await create({ ...spec, name: 'Інша' }, user)).status).toBe(403);
    expect(
      (
        await request(app)
          .patch(`${URL}/${res.body.id}`)
          .set(user.auth)
          .send({ licenseValidUntil: '2031-01-01' })
      ).status,
    ).toBe(403);
    await create({ name: 'ПП «Альфа»', licenseValidUntil: '2020-01-01' });

    // Expired ones are listed too: the form shows them as unavailable.
    const list = await request(app).get(URL).set(user.auth);
    expect(list.body.map((row: { name: string }) => row.name)).toEqual([
      'ПП «Альфа»',
      'ТОВ «Проєктбуд»',
    ]);
    expect(
      (await AuditLog.findOne({ action: 'DESIGN_ORGANIZATION_CREATED' }).lean())!,
    ).toMatchObject({ entityType: 'DesignOrganization', details: { name: spec.name } });
  });

  it('needs the name and the license date; keeps one name once', async () => {
    const res = await create({ name: ' ', licenseValidUntil: '31.12.2030' });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.details.fieldErrors).sort()).toEqual([
      'licenseValidUntil',
      'name',
    ]);
    const { body } = await create({ name: 'ТОВ «Проєктбуд»', licenseValidUntil: '2030-12-31' });
    const twice = await create({ name: 'тов «проєктбуд»', licenseValidUntil: '2030-12-31' });
    expect(twice.status).toBe(409);
    expect(twice.body.error.details.fieldErrors.name).toEqual([
      'Проєктна організація з такою назвою вже є',
    ]);

    const renewed = await request(app)
      .patch(`${URL}/${body.id}`)
      .set(admin.auth)
      .send({ licenseValidUntil: '2035-06-30' });
    expect(renewed.body.licenseValidUntil).toBe('2035-06-30');
    expect(
      (await AuditLog.findOne({ action: 'DESIGN_ORGANIZATION_UPDATED' }).lean())!.details,
    ).toMatchObject({
      changes: [{ field: 'licenseValidUntil', from: '2030-12-31', to: '2035-06-30' }],
    });
  });

  it('starts with the names of the projects and the subcontractors, licensed to 31.12.2030', async () => {
    const project = (designOrganization?: string) =>
      Project.collection.insertOne({ designOrganization, approvalNumber: '1' });
    await project('ТОВ «Проєктбуд»');
    await project('Одеське УЕГГ');
    await project('Одеське УЕГГ');
    await project('');
    await project();
    const subcontractor = (name: string, isActive = true) =>
      Subcontractor.collection.insertOne({ name, isActive, vatPayer: true });
    await subcontractor('тов «проєктбуд»');
    await subcontractor('ПП «Теплогазмонтаж»', false);

    expect(await moveDesignOrganizationsToRegister()).toEqual({ added: 3, linked: 3 });
    const rows = await DesignOrganization.find().sort({ name: 1 }).lean();
    expect(rows.map((row) => [row.name, row.licenseValidUntil.toISOString().slice(0, 10)])).toEqual(
      [
        ['Одеське УЕГГ', '2030-12-31'],
        ['ПП «Теплогазмонтаж»', '2030-12-31'],
        ['ТОВ «Проєктбуд»', '2030-12-31'],
      ],
    );
    const linked = await Project.collection.findOne({ designOrganization: 'ТОВ «Проєктбуд»' });
    expect(String(linked!.designOrganizationId)).toBe(String(rows[2]!._id));

    // Renamed by an admin since: the next run does not put the old name back.
    await DesignOrganization.updateOne({ _id: rows[1]!._id }, { name: 'ПП «ТГМ»' });
    expect(await moveDesignOrganizationsToRegister()).toEqual({ added: 0, linked: 0 });
    expect(await DesignOrganization.countDocuments()).toBe(3);
  });
});
