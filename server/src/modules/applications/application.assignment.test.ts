import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import {
  APPLICATIONS,
  type ApiSession,
  applicationFields,
  registerApplication,
  signedInWithAuth,
} from '../../test/applications';
import { useTestDb } from '../../test/db';
import { AuditLog } from '../audit/auditLog.model';
import { Engineer } from '../engineers/engineer.model';
import { ApplicationChange } from './applicationChange.model';

const app = createApp();

/** The head of the ВТВ chooses the engineer (2026-12-19, decision 104). */
describe('assigning the engineer of an application', () => {
  useTestDb();

  let registrar: ApiSession;
  let head: ApiSession;
  let appId: string;
  let boiko: string;

  beforeEach(async () => {
    registrar = await signedInWithAuth(app, { login: 'registrar' });
    // In another department: a VTV head sees every one.
    head = await signedInWithAuth(app, { login: 'head', role: 'VTV_HEAD', department: 'RENI' });
    appId = (await registerApplication(app, registrar)).id;
    const engineer = await Engineer.create({
      fullName: 'Бойко Андрій',
      department: 'ODESA',
      createdBy: registrar.user._id,
    });
    boiko = String(engineer._id);
  });

  const assign = (engineerId: string | null, version: number, who = head) =>
    request(app)
      .put(`${APPLICATIONS}/${appId}/assignment`)
      .set(who.auth)
      .send({ engineerId, version });

  it('lets the head of the ВТВ assign, change and clear it; recorded in history and audit', async () => {
    const assigned = await assign(boiko, 1);
    expect(assigned.status).toBe(200);
    expect(assigned.body.assignment).toMatchObject({
      engineerId: boiko,
      engineerName: 'Бойко Андрій',
      assignedBy: { id: String(head.user._id), fullName: 'Тестовий Користувач' },
    });
    expect(assigned.body.version).toBe(2);
    // The registrar sees it in the card.
    const card = await request(app).get(`${APPLICATIONS}/${appId}`).set(registrar.auth);
    expect(card.body.assignment.engineerName).toBe('Бойко Андрій');

    const cleared = await assign(null, 2);
    expect(cleared.body.assignment).toBeNull();

    const changes = await ApplicationChange.find({ action: 'UPDATED' }).sort({ _id: 1 }).lean();
    expect(changes.map((c) => c.changes)).toEqual([
      [{ field: 'assignment', oldValue: null, newValue: 'Бойко Андрій' }],
      [{ field: 'assignment', oldValue: 'Бойко Андрій', newValue: null }],
    ]);
    expect(await AuditLog.countDocuments({ action: 'APPLICATION_ASSIGNED' })).toBe(2);
  });

  it('refuses others, an engineer of another department, a deactivated one and an old version', async () => {
    const admin = await signedInWithAuth(app, { login: 'admin', role: 'ADMIN' });
    expect((await assign(boiko, 1, registrar)).status).toBe(403);
    expect(await AuditLog.countDocuments({ action: 'ACCESS_DENIED' })).toBe(1);

    const reni = await Engineer.create({
      fullName: 'Ткач Ярослав',
      department: 'RENI',
      createdBy: registrar.user._id,
    });
    expect((await assign(String(reni._id), 1)).body.error.details.fieldErrors).toEqual({
      engineerId: ['Оберіть інженера управління заяви'],
    });
    await Engineer.updateOne({ _id: boiko }, { isActive: false });
    expect((await assign(boiko, 1)).body.error.details.fieldErrors).toEqual({
      engineerId: ['Інженера деактивовано'],
    });
    await Engineer.updateOne({ _id: boiko }, { isActive: true });
    expect((await assign(boiko, 5)).status).toBe(409);
    // An admin assigns too.
    expect((await assign(boiko, 1, admin)).status).toBe(200);
  });

  it('lets only registrars and admins register, edit, annul and change the scan (2026-12-19)', async () => {
    // The engineer sees the application: it is assigned to them.
    const engineer = await signedInWithAuth(app, { login: 'engineer', role: 'ENGINEER' });
    await Engineer.updateOne({ _id: boiko }, { userId: engineer.user._id });
    expect((await assign(boiko, 1)).status).toBe(200);
    for (const who of [head, engineer]) {
      const edit = await request(app)
        .patch(`${APPLICATIONS}/${appId}`)
        .set(who.auth)
        .send({ version: 2, customer: 'Інший замовник' });
      expect(edit.status).toBe(403);
      expect(edit.body.error.message).toBe(
        'Редагувати заяву може лише реєстратор або адміністратор',
      );
      const annul = await request(app)
        .post(`${APPLICATIONS}/${appId}/annul`)
        .set(who.auth)
        .send({ version: 2, reason: 'Помилка' });
      expect(annul.status).toBe(403);
      expect(annul.body.error.message).toBe(
        'Анулювати заяву може лише реєстратор або адміністратор',
      );
      expect(
        (await request(app).delete(`${APPLICATIONS}/${appId}/scan`).set(who.auth)).status,
      ).toBe(403);
      const created = await request(app).post(APPLICATIONS).set(who.auth).send(applicationFields);
      expect(created.status).toBe(403);
    }
    // Refusals of editing and annulment are audited; the application is untouched.
    expect(
      await AuditLog.countDocuments({ action: 'ACCESS_DENIED', actor: head.user._id }),
    ).toBeGreaterThanOrEqual(2);
    const card = await request(app).get(`${APPLICATIONS}/${appId}`).set(registrar.auth);
    expect(card.body).toMatchObject({ status: 'ACTIVE', version: 2 });
    // The registrar still edits.
    const edited = await request(app)
      .patch(`${APPLICATIONS}/${appId}`)
      .set(registrar.auth)
      .send({ version: 2, customer: 'Інший замовник' });
    expect(edited.status).toBe(200);
  });

  it('lets the head of the ВТВ see and open applications of every department', async () => {
    const list = await request(app).get(APPLICATIONS).set(head.auth);
    expect(list.body.data.map((row: { id: string }) => row.id)).toEqual([appId]);
    const engineer = await signedInWithAuth(app, {
      login: 'engineer',
      role: 'ENGINEER',
      department: 'RENI',
    });
    expect((await request(app).get(`${APPLICATIONS}/${appId}`).set(engineer.auth)).status).toBe(
      404,
    );
  });

  it('shows a ВТВ engineer only the applications assigned to them (2026-12-19)', async () => {
    const engineerUser = await signedInWithAuth(app, { login: 'boiko', role: 'ENGINEER' });
    await Engineer.updateOne({ _id: boiko }, { userId: engineerUser.user._id });
    // The engineer signs in afresh: their engineers are read on every request anyway.
    const other = (
      await registerApplication(app, registrar, { ...applicationFields, customer: 'Інший' })
    ).id;
    const ids = async (who: ApiSession, query: Record<string, string> = {}) =>
      (
        (await request(app).get(APPLICATIONS).query(query).set(who.auth)).body.data as {
          id: string;
        }[]
      ).map((row) => row.id);

    expect(await ids(engineerUser)).toEqual([]);
    expect((await request(app).get(`${APPLICATIONS}/${appId}`).set(engineerUser.auth)).status).toBe(
      404,
    );
    await assign(boiko, 1);
    expect(await ids(engineerUser)).toEqual([appId]);
    // A filter cannot widen it.
    expect(await ids(engineerUser, { assignee: 'none' })).toEqual([]);
    const card = await request(app).get(`${APPLICATIONS}/${appId}`).set(engineerUser.auth);
    expect(card.status).toBe(200);
    expect((await request(app).get(`${APPLICATIONS}/${other}`).set(engineerUser.auth)).status).toBe(
      404,
    );

    // The head's queue and the filter by engineer; the list shows the name.
    expect(await ids(head, { assignee: 'none' })).toEqual([other]);
    expect(await ids(head, { assignee: boiko })).toEqual([appId]);
    const rows = (await request(app).get(APPLICATIONS).query({ sort: 'assignee' }).set(head.auth))
      .body.data as { id: string; assigneeName: string | null }[];
    expect(rows.map((row) => row.assigneeName)).toEqual(['Бойко Андрій', null]);
  });
});
