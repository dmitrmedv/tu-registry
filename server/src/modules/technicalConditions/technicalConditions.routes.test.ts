import { existsSync } from 'node:fs';
import { Types } from 'mongoose';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { createApp } from '../../app';
import {
  APPLICATIONS,
  type ApiSession,
  registerApplication,
  signedInWithAuth,
  RESPONSE_REMARKS,
  clarifiedOn,
} from '../../test/applications';
import { useTestDb } from '../../test/db';
import { clock } from '../../utils/clock';
import { backfillTechnicalConditionsCustomer } from '../applications/application.migration';
import { ApplicationChange } from '../applications/applicationChange.model';
import { AuditLog } from '../audit/auditLog.model';
import { Engineer } from '../engineers/engineer.model';
import { scanPath } from '../scans/scan.storage';
import { TuPayment } from '../tuPayments/tuPayment.model';
import { TechnicalConditions } from './technicalConditions.model';

const app = createApp();
const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);

describe('technical conditions of an application', () => {
  useTestDb();

  let now: MockInstance<() => Date>;
  let owner: ApiSession;
  let elsewhere: ApiSession;
  let admin: ApiSession;
  let applicationId: string;
  let engineerId: string;

  beforeEach(async () => {
    // Registered on Monday 02.11.2026.
    now = vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-11-02T09:00:00Z'));
    owner = await signedInWithAuth(app, { login: 'owner' });
    elsewhere = await signedInWithAuth(app, { login: 'elsewhere', department: 'RENI' });
    admin = await signedInWithAuth(app, { login: 'boss', role: 'ADMIN' });
    applicationId = (await registerApplication(app, owner)).id;
    engineerId = String(
      (
        await Engineer.create({
          fullName: 'Бойко Андрій',
          department: 'ODESA',
          createdBy: admin.user._id,
        })
      )._id,
    );
    now.mockReturnValue(new Date('2026-11-20T09:00:00Z'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const url = (path = '') => `${APPLICATIONS}/${applicationId}/technical-conditions${path}`;
  const fields = {
    tuNumber: '32',
    preparedDate: '2026-11-16',
    gasFlow: '2,5',
    connectionType: 'STANDARD',
    gasPressure: 'LOW',
    connectionPoint: 'UNDERGROUND',
    objectName: 'Житловий будинок',
    functionalPurpose: 'Опалення, гаряче водопостачання, приготування їжі',
    capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
    objectConnectionPoint: 'Вузол обліку на фасаді будинку',
    meteringPoint: 'Лічильник на фасаді будинку',
  };
  const add = (body: Record<string, unknown> = {}, who = owner) =>
    request(app)
      .post(url())
      .set(who.auth)
      .send({ ...fields, engineer: engineerId, ...body });
  const list = (who = owner) => request(app).get(url()).set(who.auth);
  const patch = (id: string, body: Record<string, unknown>, who = owner) =>
    request(app)
      .patch(url(`/${id}`))
      .set(who.auth)
      .send(body);
  const cancel = (id: string, version: number) =>
    request(app)
      .post(url(`/${id}/cancel`))
      .set(owner.auth)
      .send({ version, reason: 'Помилка' });

  it('requires the capacity location, the connection and metering points (2026-12-19)', async () => {
    const missing = await add({
      capacityLocation: ' ',
      objectConnectionPoint: undefined,
      meteringPoint: '',
    });
    expect(missing.status).toBe(400);
    expect(missing.body.error.details.fieldErrors).toEqual({
      capacityLocation: ['Вкажіть: місце забезпечення потужності'],
      objectConnectionPoint: ['Вкажіть: точка приєднання обʼєкта'],
      meteringPoint: ['Вкажіть: прогнозована точка вимірювання'],
    });
    const created = await add({ meteringPoint: 'Лічильник\nна фасаді' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
      objectConnectionPoint: 'Вузол обліку на фасаді будинку',
      meteringPoint: 'Лічильник на фасаді',
      document: null,
    });
    // An older set gets them with its first change.
    await TechnicalConditions.updateOne({}, { $unset: { capacityLocation: 1 } });
    const older = await patch(created.body.id, { version: 1, tuNumber: '33' });
    expect(older.status).toBe(400);
    expect(older.body.error.details.fieldErrors).toEqual({
      capacityLocation: ['Вкажіть: місце забезпечення потужності'],
    });
  });

  it('takes conditions without number and date: not prepared until dated (2026-12-19)', async () => {
    const stage = async () =>
      (await request(app).get(`${APPLICATIONS}/${applicationId}`).set(owner.auth)).body.stage;
    const created = await add({ tuNumber: '', preparedDate: undefined });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ tuNumber: null, preparedDate: null, workingDays: null });
    expect(await stage()).toBe('REGISTERED');
    const processing = (
      await request(app).get(`${APPLICATIONS}/${applicationId}/processing`).set(owner.auth)
    ).body;
    expect(processing.deadlines.tu.done).toBe(false);
    expect(processing.events.map((e: { type: string }) => e.type)).toEqual(['REGISTERED']);

    // Registered once agreed: number and date, then prepared.
    const dated = await patch(created.body.id, {
      version: 1,
      tuNumber: '32',
      preparedDate: '2026-11-16',
    });
    expect(dated.status).toBe(200);
    expect(dated.body).toMatchObject({ tuNumber: '32', preparedDate: '2026-11-16' });
    expect(await stage()).toBe('TU_PREPARED');
    // Number and date go together (2026-12-19): the date alone is not cleared.
    const alone = await patch(created.body.id, { version: 2, preparedDate: '' });
    expect(alone.body.error.details.fieldErrors.preparedDate).toEqual([
      'Вкажіть дату ТУ разом із номером',
    ]);
    // Both cleared: not prepared again.
    await patch(created.body.id, { version: 2, tuNumber: '', preparedDate: '' }).expect(200);
    expect(await stage()).toBe('REGISTERED');
  });

  it('numbers the conditions anew each year, the smallest free number first (2026-12-19)', async () => {
    const next = (date: string, tu?: string) =>
      request(app)
        .get(url(`/next-number?date=${date}${tu ? `&tu=${tu}` : ''}`))
        .set(owner.auth);
    expect((await next('2026-11-17')).body).toEqual({ tuNumber: '1' });
    // A first typed № 9 leaves 1 to the next one; leading zeros are dropped.
    const nine = await add({ tuNumber: '009' });
    expect(nine.status).toBe(201);
    expect(nine.body.tuNumber).toBe('9');
    expect((await next('2026-11-17')).body).toEqual({ tuNumber: '1' });
    // Its own number is free to the set being edited.
    expect((await next('2026-11-17', nine.body.id)).body).toEqual({ tuNumber: '1' });
    // A new year starts from 1 again.
    expect((await next('2027-01-05')).body).toEqual({ tuNumber: '1' });

    // No number twice in a year in the department, a cancelled set's included.
    // Registered today, 20.11.2026.
    applicationId = (await registerApplication(app, owner)).id;
    const twice = await add({ tuNumber: '9', preparedDate: '2026-11-20' });
    expect(twice.status).toBe(400);
    expect(twice.body.error.details.fieldErrors.tuNumber).toEqual([
      'ТУ № 9 за 2026 рік уже зареєстровані',
    ]);
    const first = await add({ tuNumber: '1', preparedDate: '2026-11-20' });
    expect(first.status).toBe(201);
    expect((await next('2026-11-17')).body).toEqual({ tuNumber: '2' });
    const changed = await patch(first.body.id, { version: 1, tuNumber: '9' });
    expect(changed.body.error.details.fieldErrors.tuNumber).toEqual([
      'ТУ № 9 за 2026 рік уже зареєстровані',
    ]);
    // Not a whole number, or a number without its date: refused.
    expect(
      (await add({ tuNumber: '0032/ТУ', preparedDate: '2026-11-20' })).body.error.details
        .fieldErrors.tuNumber,
    ).toEqual(['Номер ТУ — ціле число від 1']);
    expect((await add({ tuNumber: '5', preparedDate: '' })).body.error.details.fieldErrors).toEqual(
      {
        preparedDate: ['Вкажіть дату ТУ разом із номером'],
      },
    );
  });

  it('writes the conditions to the application’s executor (2026-12-19)', async () => {
    // Nobody assigned and no engineer named: they wait for the assignment.
    const waiting = await request(app).post(url()).set(owner.auth).send(fields);
    expect(waiting.status).toBe(409);
    expect(waiting.body.error.code).toBe('NOT_ASSIGNED');

    const other = await Engineer.create({
      fullName: 'Гук Олена',
      department: 'ODESA',
      createdBy: admin.user._id,
    });
    const assigned = await request(app)
      .put(`${APPLICATIONS}/${applicationId}/assignment`)
      .set(admin.auth)
      .send({ engineerId: String(other._id), version: 1 });
    expect(assigned.status).toBe(200);
    // The executor, whoever an older client names.
    const created = await add({ engineer: engineerId });
    expect(created.status).toBe(201);
    expect(created.body.engineer).toEqual({ id: String(other._id), fullName: 'Гук Олена' });
  });

  it('keeps the conditions as a Word document, optional (2026-12-19)', async () => {
    const { id } = (await add()).body;
    const docx = (text: string) => Buffer.from(`PK\x03\x04${text}`, 'latin1');
    const put = (body: Buffer, filename: string) =>
      request(app)
        .put(url(`/${id}/document`))
        .set(owner.auth)
        .attach('document', body, {
          filename,
          contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        });
    expect((await put(Buffer.from('not a zip'), 'ТУ.docx')).body.error.code).toBe('NOT_DOCX');
    const first = await put(docx('first'), 'ТУ 0032.docx');
    expect(first.status).toBe(200);
    expect(first.body.document).toMatchObject({ name: 'ТУ 0032.docx' });
    const firstFile = (await TechnicalConditions.findById(id).lean())!.document!.fileId;

    const second = await put(docx('second'), 'ТУ 0032 нова.docx');
    expect(second.body.document).toMatchObject({ name: 'ТУ 0032 нова.docx' });
    expect(existsSync(scanPath(firstFile, 'docx'))).toBe(false);
    const download = await request(app)
      .get(url(`/${id}/document`))
      .set(owner.auth)
      .responseType('blob');
    expect(download.status).toBe(200);
    expect(Buffer.from(download.body as Buffer).toString('latin1')).toContain('second');
    // Optional: removed too, its file with it.
    const secondFile = (await TechnicalConditions.findById(id).lean())!.document!.fileId;
    const withoutDocument = await request(app)
      .delete(url(`/${id}/document`))
      .set(owner.auth);
    expect(withoutDocument.status).toBe(200);
    expect(withoutDocument.body.document).toBeNull();
    expect(existsSync(scanPath(secondFile, 'docx'))).toBe(false);

    // Deleted for good with the conditions.
    const thirdFile =
      (await put(docx('third'), 'ТУ 0032.docx')).body &&
      (await TechnicalConditions.findById(id).lean())!.document!.fileId;
    const removed = await request(app)
      .delete(url(`/${id}`))
      .query({ version: 1 })
      .set(admin.auth);
    expect(removed.status).toBe(204);
    expect(existsSync(scanPath(thirdFile, 'docx'))).toBe(false);
  });

  it('requires the object’s name and purpose; an older set gets them with its change (2026-12-16)', async () => {
    const missing = await add({ objectName: ' ', functionalPurpose: undefined });
    expect(missing.status).toBe(400);
    expect(missing.body.error.details.fieldErrors).toEqual({
      objectName: ['Вкажіть: назва'],
      functionalPurpose: ['Вкажіть: функціональне призначення'],
    });
    expect(
      (await add({ objectName: 'а'.repeat(1001) })).body.error.details.fieldErrors.objectName,
    ).toEqual(['назва: не більше 1000 символів']);

    const { id } = (await add({ functionalPurpose: 'Опалення,\nхарчоприготування' })).body;
    expect((await list()).body[0]).toMatchObject({
      objectName: 'Житловий будинок',
      functionalPurpose: 'Опалення, харчоприготування',
    });
    // A set made before the fields: a change asks for them.
    await TechnicalConditions.updateOne({}, { $unset: { objectName: 1, functionalPurpose: 1 } });
    expect((await list()).body[0]).toMatchObject({ objectName: null, functionalPurpose: null });
    const refused = await patch(id, { version: 1, comment: 'Уточнено' });
    expect(refused.status).toBe(400);
    expect(Object.keys(refused.body.error.details.fieldErrors)).toEqual([
      'objectName',
      'functionalPurpose',
    ]);
    const changed = await patch(id, {
      version: 1,
      objectName: 'Котельня',
      functionalPurpose: 'Опалення',
    });
    expect(changed.status).toBe(200);
    const change = await ApplicationChange.findOne({ action: 'UPDATED' }).lean();
    expect(change!.changes.map((c) => c.field)).toEqual(['objectName', 'functionalPurpose']);
  });

  it('records technical conditions without any response, with working days of 10', async () => {
    const res = await add();

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      applicationId,
      tuNumber: '32',
      objectName: 'Житловий будинок',
      functionalPurpose: 'Опалення, гаряче водопостачання, приготування їжі',
      capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
      objectConnectionPoint: 'Вузол обліку на фасаді будинку',
      meteringPoint: 'Лічильник на фасаді будинку',
      preparedDate: '2026-11-16',
      engineer: { id: engineerId, fullName: 'Бойко Андрій' },
      gasFlow: 2.5,
      connectionType: 'STANDARD',
      gasPressure: 'LOW',
      connectionPoint: 'UNDERGROUND',
      workingDays: 10, // 03.11–16.11: the last day of the term
      scan: null,
      cancellation: null,
      version: 1,
    });
    expect(await AuditLog.findOne({ action: 'TU_CREATED' }).lean()).toMatchObject({
      entityType: 'TechnicalConditions',
      details: { regNumber: '1т/26-8', tuNumber: '32', preparedDate: '2026-11-16' },
    });
    const journal = await request(app).get('/api/v1/audit').set(admin.auth);
    expect(journal.body.data[0].entityLabel).toBe('32 до заяви 1т/26-8');
  });

  it('takes the application customer and address unless the conditions name their own', async () => {
    const { body: application } = await request(app)
      .get(`${APPLICATIONS}/${applicationId}`)
      .set(owner.auth);
    const res = await add();
    expect(res.body).toMatchObject({
      customer: application.customer,
      address: `${application.settlement}, ${application.objectAddress}`,
    });

    await cancel(res.body.id, 1);
    const own = await add({
      tuNumber: '33',
      customer: '  ТОВ «Інший»  ',
      address: 'м. Одеса, вул. Нова, 2',
    });
    expect(own.status).toBe(201);
    expect(own.body).toMatchObject({ customer: 'ТОВ «Інший»', address: 'м. Одеса, вул. Нова, 2' });
    expect((await add({ customer: ' ' })).body.error.details.fieldErrors.customer).toEqual([
      'Вкажіть: замовник за ТУ',
    ]);
  });

  it('journals a changed customer or address without the values', async () => {
    const { body: tu } = await add();
    const edited = await patch(tu.id, {
      version: 1,
      customer: 'Франко Іван Якович',
      address: 'м. Одеса, вул. Лесі Українки, 34',
    });
    expect(edited.body).toMatchObject({
      customer: 'Франко Іван Якович',
      address: 'м. Одеса, вул. Лесі Українки, 34',
      version: 2,
    });
    const audit = await AuditLog.findOne({ action: 'TU_UPDATED' }).lean();
    expect(audit?.details).toMatchObject({ regNumber: '1т/26-8', tuNumber: '32' });
    expect((audit?.details as { changes: unknown }).changes).toEqual([
      { field: 'customer' },
      { field: 'address' },
    ]);
    expect(JSON.stringify(audit)).not.toMatch(/Франко|Українки/);
  });

  it('takes who does what from the application, keeps a comment, journals it without its text', async () => {
    const { body: tu } = await add();
    expect(tu).toMatchObject({
      projectDeveloper: 'CUSTOMER',
      meterInstaller: 'GRM_OPERATOR',
      comment: null,
    });
    const edited = await patch(tu.id, {
      version: 1,
      projectDeveloper: 'GRM_OPERATOR',
      comment: '  Котельня на даху  ',
    });
    expect(edited.body).toMatchObject({
      projectDeveloper: 'GRM_OPERATOR',
      meterInstaller: 'GRM_OPERATOR',
      comment: 'Котельня на даху',
      version: 2,
    });
    const audit = await AuditLog.findOne({ action: 'TU_UPDATED' }).lean();
    expect((audit?.details as { changes: unknown }).changes).toEqual([
      { field: 'projectDeveloper', from: 'CUSTOMER', to: 'GRM_OPERATOR' },
      { field: 'comment' },
    ]);
    expect(JSON.stringify(audit)).not.toMatch(/Котельня/);
    const history = await ApplicationChange.findOne({ 'changes.field': 'comment' }).lean();
    expect(JSON.stringify(history)).toMatch(/Котельня на даху/);

    // An empty comment clears it.
    const cleared = await patch(tu.id, { version: 2, comment: '' });
    expect(cleared.body.comment).toBeNull();
  });

  it('gives sets prepared before the fields the application customer and address, once', async () => {
    const { body: application } = await request(app)
      .get(`${APPLICATIONS}/${applicationId}`)
      .set(owner.auth);
    const { body: old } = await add({ customer: 'Свій', address: 'Своя' });
    await cancel(old.id, 1);
    const { body: current } = await add({ tuNumber: '33', customer: 'Свій', address: 'Своя' });
    await TechnicalConditions.collection.updateOne(
      { _id: new Types.ObjectId(old.id) },
      { $unset: { customer: '', address: '' } },
    );

    expect(await backfillTechnicalConditionsCustomer()).toBe(1);
    expect(await backfillTechnicalConditionsCustomer()).toBe(0);
    const rows = (await list()).body as { id: string; customer: string; address: string }[];
    expect(rows.find((row) => row.id === old.id)).toMatchObject({
      customer: application.customer,
      address: `${application.settlement}, ${application.objectAddress}`,
    });
    // Written by a person: never overwritten.
    expect(rows.find((row) => row.id === current.id)).toMatchObject({
      customer: 'Свій',
      address: 'Своя',
    });
  });

  it('follows a response whose documents came, without closing anything', async () => {
    const response = await request(app)
      .post(`${APPLICATIONS}/${applicationId}/responses`)
      .set(admin.auth)
      .send({
        outgoingNumber: '125',
        responseDate: '2026-11-06',
        engineer: engineerId,
        ...RESPONSE_REMARKS,
      });
    await request(app)
      .patch(`${APPLICATIONS}/${applicationId}/responses/${response.body.id}`)
      .set(owner.auth)
      .send({ version: 1, ...clarifiedOn('2026-11-10') });

    const res = await add({ preparedDate: '2026-11-17' });
    expect(res.body.workingDays).toBe(11);
    expect(
      (await request(app).get(`${APPLICATIONS}/${applicationId}/responses`).set(owner.auth)).body,
    ).toHaveLength(1);
  });

  it('keeps one valid set per application: another only after cancelling', async () => {
    const { body: first } = await add();

    const second = await add({ tuNumber: '33' });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('DOCUMENT_TAKEN');

    await cancel(first.id, 1);
    const replacement = await add({ tuNumber: '33' });
    expect(replacement.status).toBe(201);

    // Restoring the first while the replacement is valid would make two.
    const restore = await request(app)
      .post(url(`/${first.id}/restore`))
      .set(admin.auth)
      .send({ version: 2 });
    expect(restore.status).toBe(409);
    expect(restore.body.error.message).toBe(
      'У заяви вже є інші чинні технічні умови: спершу скасуйте їх.',
    );

    await cancel(replacement.body.id, 1);
    const restored = await request(app)
      .post(url(`/${first.id}/restore`))
      .set(admin.auth)
      .send({ version: 2 });
    expect(restored.body).toMatchObject({ cancellation: null, version: 3 });
    expect((await list()).body.map((tu: { tuNumber: string }) => tu.tuNumber)).toEqual([
      '32',
      '33',
    ]);
  });

  it('checks the date, the engineer and the gas flow', async () => {
    expect((await add({ preparedDate: '2026-11-01' })).body.error.details.fieldErrors).toEqual({
      preparedDate: ['Дата підготовки ТУ не може бути раніше дати реєстрації заяви (02.11.2026)'],
    });
    expect((await add({ preparedDate: '2026-11-21' })).status).toBe(400);
    expect((await add({ gasFlow: '0,0001' })).status).toBe(400);
    expect((await add({ gasFlow: 0 })).status).toBe(400);
    expect((await add({ connectionPoint: 'AIR' })).status).toBe(400);

    const reni = await Engineer.create({
      fullName: 'Ренійський Інженер',
      department: 'RENI',
      createdBy: admin.user._id,
    });
    expect((await add({ engineer: String(reni._id) })).body.error.details.fieldErrors).toEqual({
      engineer: ['Оберіть інженера управління заяви'],
    });
    expect(await TechnicalConditions.countDocuments()).toBe(0);
  });

  it('needs no gas flow, pressure or point for a reconstruction, on the whole set', async () => {
    expect((await add({ gasFlow: '' })).body.error.details.fieldErrors).toEqual({
      gasFlow: ['Вкажіть потужність'],
    });
    const { body: tu } = await add({
      connectionType: 'RECONSTRUCTION',
      gasFlow: '',
      gasPressure: null,
      connectionPoint: undefined,
    });
    expect(tu).toMatchObject({
      connectionType: 'RECONSTRUCTION',
      gasFlow: null,
      gasPressure: null,
      connectionPoint: null,
    });

    // Another type needs them: given with it, or refused.
    const refused = await patch(tu.id, { version: 1, connectionType: 'STANDARD', gasFlow: 2 });
    expect(refused.status).toBe(400);
    expect(refused.body.error.details.fieldErrors).toEqual({
      gasPressure: ['Оберіть тиск газу'],
      connectionPoint: ['Оберіть точку приєднання'],
    });
    const standard = await patch(tu.id, {
      version: 1,
      connectionType: 'STANDARD',
      gasFlow: 2,
      gasPressure: 'LOW',
      connectionPoint: 'UNDERGROUND',
    });
    expect(standard.body).toMatchObject({ connectionType: 'STANDARD', gasFlow: 2, version: 2 });
    expect((await patch(tu.id, { version: 2, gasFlow: null })).status).toBe(400);
  });

  it('edits with the version seen, keeps a deactivated engineer, audits what changed', async () => {
    const { body: tu } = await add();
    await request(app)
      .patch(`/api/v1/engineers/${engineerId}`)
      .set(admin.auth)
      .send({ isActive: false });

    const edited = await patch(tu.id, {
      version: 1,
      gasFlow: 3,
      gasPressure: 'MEDIUM',
      engineer: engineerId,
    });
    expect(edited.body).toMatchObject({
      gasFlow: 3,
      gasPressure: 'MEDIUM',
      engineer: { fullName: 'Бойко Андрій' },
      version: 2,
    });
    expect((await patch(tu.id, { version: 1, gasFlow: 4 })).status).toBe(409);
    expect(await AuditLog.findOne({ action: 'TU_UPDATED' }).lean()).toMatchObject({
      details: {
        changes: [
          { field: 'gasFlow', from: 2.5, to: 3 },
          { field: 'gasPressure', from: 'LOW', to: 'MEDIUM' },
        ],
      },
    });
  });

  it('hides another department’s application, freezes an annulled one and cancelled sets', async () => {
    const { body: tu } = await add();

    expect((await list(elsewhere)).status).toBe(404);
    expect((await add({}, elsewhere)).status).toBe(404);
    await cancel(tu.id, 1);
    expect((await patch(tu.id, { version: 2, gasFlow: 4 })).body.error.code).toBe(
      'DOCUMENT_CANCELLED',
    );
    expect(
      (
        await request(app)
          .post(url(`/${tu.id}/restore`))
          .set(owner.auth)
          .send({ version: 2 })
      ).status,
    ).toBe(403);

    await request(app)
      .post(`${APPLICATIONS}/${applicationId}/annul`)
      .set(owner.auth)
      .send({ reason: 'Замовник відкликав', version: 1 });
    expect((await add()).body.error.code).toBe('APPLICATION_ANNULLED');
    expect((await list()).body).toHaveLength(1);
  });

  it('keeps a replaced scan and removes every file with the application', async () => {
    const { body: tu } = await add();
    const upload = (text: string) =>
      request(app)
        .put(url(`/${tu.id}/scan`))
        .set(owner.auth)
        .attach('scan', pdf(text), { filename: `${text}.pdf`, contentType: 'application/pdf' });
    await upload('перші');
    const { body } = await upload('другі');

    expect(body.scan.name).toBe('другі.pdf');
    expect(body.previousScans.map((scan: { name: string }) => scan.name)).toEqual(['перші.pdf']);
    const earlier = await request(app)
      .get(url(`/${tu.id}/scan`))
      .query({ file: body.previousScans[0].id })
      .set(admin.auth);
    expect(earlier.status).toBe(200);
    expect(
      (
        await request(app)
          .get(url(`/${tu.id}/scan`))
          .set(elsewhere.auth)
      ).status,
    ).toBe(404);

    const stored = await TechnicalConditions.findById(tu.id).lean();
    const files = [stored!.scan!.fileId, body.previousScans[0].id as string];
    const version = (await request(app).get(`${APPLICATIONS}/${applicationId}`).set(admin.auth))
      .body.version as number;
    await request(app)
      .delete(`${APPLICATIONS}/${applicationId}`)
      .query({ version })
      .set(admin.auth);
    expect(await TechnicalConditions.countDocuments()).toBe(0);
    expect(files.map((file) => existsSync(scanPath(file)))).toEqual([false, false]);
  });

  it('is deleted for good by an admin only, with its payment and every scan', async () => {
    const { body: tu } = await add({ connectionType: 'NON_STANDARD' });
    const attach = (path: string) =>
      request(app)
        .put(url(`/${tu.id}${path}`))
        .set(owner.auth)
        .attach('scan', pdf(path), { filename: 'скан.pdf', contentType: 'application/pdf' });
    await attach('/scan');
    await request(app)
      .put(url(`/${tu.id}/payment`))
      .set(owner.auth)
      .send({ invoiceNumber: '125/Б', invoiceDate: '2026-11-17', amount: '2750' });
    await attach('/payment/scans/receipt');
    const files = [
      (await TechnicalConditions.findById(tu.id).lean())!.scan!.fileId,
      (await TuPayment.findOne().lean())!.receiptScan!.fileId,
    ];
    const version = (await TechnicalConditions.findById(tu.id).lean())!.version;
    const remove = (who: ApiSession, query: Record<string, unknown>) =>
      request(app)
        .delete(url(`/${tu.id}`))
        .query(query)
        .set(who.auth);

    expect((await remove(owner, { version })).status).toBe(403);
    expect((await remove(admin, {})).status).toBe(400);
    expect((await remove(admin, { version: version + 1 })).body.error.code).toBe(
      'VERSION_CONFLICT',
    );
    expect((await remove(admin, { version })).status).toBe(204);

    expect(await TechnicalConditions.countDocuments()).toBe(0);
    expect(await TuPayment.countDocuments()).toBe(0);
    expect(files.map((file) => existsSync(scanPath(file)))).toEqual([false, false]);
    expect((await remove(admin, { version })).status).toBe(404);
    expect(await AuditLog.findOne({ action: 'TU_DELETED' }).lean()).toMatchObject({
      actor: admin.user._id,
      entityType: 'TechnicalConditions',
      details: { applicationId, tuNumber: '32', paymentInvoiceNumber: '125/Б' },
    });
    // The application may get its technical conditions again.
    expect((await add()).status).toBe(201);
  });

  it('removes the current scan for the department of the application only', async () => {
    const { body: tu } = await add();
    const scan = url(`/${tu.id}/scan`);
    await request(app)
      .put(scan)
      .set(owner.auth)
      .attach('scan', pdf('перші'), { filename: 'перші.pdf', contentType: 'application/pdf' });
    const fileId = (await TechnicalConditions.findById(tu.id).lean())!.scan!.fileId;

    expect((await request(app).delete(scan).set(elsewhere.auth)).status).toBe(404);
    const res = await request(app).delete(scan).set(owner.auth);
    expect(res.status).toBe(200);
    expect(res.body.scan).toBeNull();
    expect(existsSync(scanPath(fileId))).toBe(false);
    expect((await request(app).delete(scan).set(owner.auth)).status).toBe(404);
    const entry = await AuditLog.findOne({ action: 'TU_UPDATED' }).sort({ createdAt: -1 }).lean();
    expect(entry!.details).toMatchObject({ changes: [{ field: 'scan', from: 'файл', to: null }] });
  });
});
