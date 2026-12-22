import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app';
import {
  APPLICATIONS,
  type ApiSession,
  designOrganizationId,
  registerApplication,
  signedInWithAuth,
} from '../../test/applications';
import { useTestDb } from '../../test/db';
import { clock } from '../../utils/clock';
import { ApplicationChange } from '../applications/applicationChange.model';
import { AuditLog } from '../audit/auditLog.model';
import { Engineer } from '../engineers/engineer.model';
import { scanPath, storeScan } from '../scans/scan.storage';
import { TechnicalConditions } from '../technicalConditions/technicalConditions.model';
import { dropInvoiceScans } from './invoice.migration';
import { Invoice } from './invoice.model';

const app = createApp();
const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);

// The Excel calculation of 2026-11-21: 2 228 653,20 + 121 792,51 + 225 727,08 = 2 576 172,79.
const works = [
  { group: 'CONSTRUCTION', name: 'Будівельно-монтажні роботи', amount: '2 228 653,20' },
  { group: 'TIE_IN', name: 'Врізання', amount: 121792.51 },
  { group: 'WORK_PLAN', name: 'Витрати газу', amount: 37152.36 },
  { group: 'WORK_PLAN', name: 'Встановлення/зняття тимчасових заглушок', amount: 25088.17 },
  { group: 'WORK_PLAN', name: 'Позачерговий техогляд станцій катодного захисту', amount: 16655.56 },
  { group: 'WORK_PLAN', name: 'Пуск та наладка ШРП', amount: 63434 },
  { group: 'WORK_PLAN', name: 'Відновлення газопостачання', amount: 83396.99 },
];

describe('invoices', () => {
  useTestDb();

  let owner: ApiSession;
  let elsewhere: ApiSession;
  let admin: ApiSession;
  let applicationId: string;

  beforeEach(async () => {
    // Registered on 02.11.2026, TU of 05.11, the project approved on 06.11, today 23.11.
    const now = vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-11-02T09:00:00Z'));
    owner = await signedInWithAuth(app, { login: 'owner' });
    elsewhere = await signedInWithAuth(app, { login: 'elsewhere', department: 'RENI' });
    admin = await signedInWithAuth(app, { login: 'boss', role: 'ADMIN' });
    applicationId = (await registerApplication(app, owner)).id;
    const engineer = await Engineer.create({
      fullName: 'Бойко Андрій',
      department: 'ODESA',
      createdBy: admin.user._id,
    });
    now.mockReturnValue(new Date('2026-11-23T09:00:00Z'));
    await request(app)
      .post(`${APPLICATIONS}/${applicationId}/technical-conditions`)
      .set(owner.auth)
      .send({
        tuNumber: '32',
        objectName: 'Житловий будинок',
        functionalPurpose: 'Опалення, гаряче водопостачання, приготування їжі',
        capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
        objectConnectionPoint: 'Вузол обліку на фасаді будинку',
        meteringPoint: 'Лічильник на фасаді будинку',
        preparedDate: '2026-11-05',
        engineer: String(engineer._id),
        gasFlow: 2.5,
        connectionType: 'NON_STANDARD',
        gasPressure: 'LOW',
        connectionPoint: 'UNDERGROUND',
      });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const addProject = async () =>
    request(app)
      .post(`${APPLICATIONS}/${applicationId}/projects`)
      .set(owner.auth)
      .send({
        approvalNumber: '86',
        approvalDate: '2026-11-06',
        designOrganizationId: await designOrganizationId(),
      });
  const url = (path = '') => `${APPLICATIONS}/${applicationId}/invoices${path}`;
  const create = (body: Record<string, unknown> = {}, who = owner) =>
    request(app)
      .post(url())
      .set(who.auth)
      .send({
        invoiceNumber: '6442/1',
        agreementNumber: 1,
        invoiceDate: '2026-11-20',
        works,
        ...body,
      });

  it('needs a valid project; adds up the groups as the Excel calculation did', async () => {
    expect((await create()).body.error.code).toBe('NO_PROJECT');
    await addProject();

    const res = await create();

    expect(res.status).toBe(201);
    expect(res.body.totals).toEqual({
      CONSTRUCTION: 2228653.2,
      TIE_IN: 121792.51,
      WORK_PLAN: 225727.08,
      EARTHWORKS: 0,
      total: 2576172.79,
    });
    expect(res.body.works).toHaveLength(7);
    expect(res.body.agreementNumber).toBe(1);
    expect((await create({ agreementNumber: '' })).body.error.details.fieldErrors).toEqual({
      agreementNumber: ['Вкажіть № додаткової угоди'],
    });
    // 06.11 → 20.11, both counted as in Excel (2026-11-22): eleven working days, one too many.
    expect(res.body).toMatchObject({ workingDays: 11, overdueBy: 1 });
    expect((await request(app).get(url()).set(elsewhere.auth)).status).toBe(404);
    expect(await ApplicationChange.exists({ 'document.kind': 'INVOICE' })).toBeTruthy();
    const audit = (await AuditLog.findOne({ action: 'INVOICE_CREATED' }).lean())!;
    expect(audit.details).toMatchObject({ invoiceNumber: '6442/1' });
    const timeline = await request(app)
      .get(`${APPLICATIONS}/${applicationId}/processing`)
      .set(owner.auth);
    expect(timeline.body.events.at(-1)).toMatchObject({
      type: 'INVOICE',
      number: '6442/1',
      norm: 10,
      overdueBy: 1,
    });
  });

  it('is one sum for a standard connection: after the contract, before the project (2026-12-01)', async () => {
    await TechnicalConditions.updateOne({}, { $set: { connectionType: 'STANDARD' } });
    const standard = (body: Record<string, unknown> = {}) =>
      request(app)
        .post(url('/standard'))
        .set(owner.auth)
        .send({ amount: '18 450,60', ...body });

    expect((await standard()).body.error.code).toBe('NO_CONTRACT');
    await request(app).post(`${APPLICATIONS}/${applicationId}/contracts`).set(owner.auth).send({
      contractNumber: '1',
      contractDate: '2026-11-16',
      department: 'ODESA',
      customer: 'Франко Іван Якович',
      address: 'м. Одеса, вул. Лесі Українки, 34',
    });
    expect((await standard({ amount: '' })).status).toBe(400);
    const res = await standard();
    expect(res.status).toBe(201);
    // No number or date of its own: the day it is entered.
    expect(res.body).toMatchObject({
      standard: true,
      invoiceNumber: null,
      invoiceDate: '2026-11-23',
      projectId: null,
      agreementNumber: null,
      workingDays: null,
      overdueBy: 0,
      works: [{ group: 'CONSTRUCTION', name: 'Вартість стандартного приєднання', amount: 18450.6 }],
    });
    expect(res.body.totals.total).toBe(18450.6);
    // One valid per application.
    expect((await standard()).body.error.code).toBe('DOCUMENT_TAKEN');
    // The certificate of the cost is its basis (PDF).
    const certificate = await request(app)
      .put(url(`/${res.body.id}/files/basis`))
      .set(owner.auth)
      .attach('scan', pdf('д'), { filename: 'Довідка.pdf', contentType: 'application/pdf' });
    expect(certificate.body.basis).toMatchObject({ name: 'Довідка.pdf' });

    // Changed by its own form only, the sum journalled.
    const asWorks = await request(app)
      .patch(url(`/${res.body.id}`))
      .set(owner.auth)
      .send({ agreementNumber: 1, invoiceDate: '2026-11-20', works, version: 1 });
    expect(asWorks.body.error.code).toBe('STANDARD_CONNECTION');
    const changed = await request(app)
      .patch(url(`/${res.body.id}/standard`))
      .set(owner.auth)
      .send({ amount: '19 000', version: certificate.body.version });
    expect(changed.status).toBe(200);
    expect(changed.body.totals.total).toBe(19000);
    const entry = (await AuditLog.findOne({ action: 'INVOICE_UPDATED' }).sort({ _id: -1 }).lean())!;
    expect(entry.details).toMatchObject({
      changes: [
        {
          field: 'amount',
          from: expect.stringMatching(/^18\s450,60 грн$/),
          to: expect.stringMatching(/^19\s000,00 грн$/),
        },
      ],
    });

    // No calculation of works for it, and its project takes no estimate.
    await addProject();
    expect((await create()).body.error.code).toBe('STANDARD_CONNECTION');
    const estimate = await request(app)
      .post(`${APPLICATIONS}/${applicationId}/estimates`)
      .set(owner.auth)
      .send({ queue: 1, amount: '1 000' });
    expect(estimate.status).toBe(409);
    expect(estimate.body.error.code).toBe('STANDARD_CONNECTION');

    // Cancelled, another may be made; the first is not restored while it stands.
    await request(app)
      .post(url(`/${res.body.id}/cancel`))
      .set(owner.auth)
      .send({ reason: 'Помилка', version: changed.body.version });
    expect((await standard()).status).toBe(201);
    const restored = await request(app)
      .post(url(`/${res.body.id}/restore`))
      .set(admin.auth)
      .send({ version: changed.body.version + 1 });
    expect(restored.body.error.code).toBe('DOCUMENT_TAKEN');
  });

  it('takes several invoices, shows a late one as overdue, checks the works and dates', async () => {
    await addProject();
    // 06.11 → 19.11: the tenth working day, the last of the term.
    const inTime = await create({ invoiceDate: '2026-11-19' });
    expect(inTime.body).toMatchObject({ workingDays: 10, overdueBy: 0 });
    const late = await create({ invoiceNumber: '6442/2', invoiceDate: '2026-11-23' });
    expect(late.body).toMatchObject({ workingDays: 12, overdueBy: 2 });
    // A later queue's agreement has no term (2026-11-29): none counted, none overdue.
    const queue = await create({
      invoiceNumber: '6442/3',
      agreementNumber: 2,
      invoiceDate: '2026-11-23',
    });
    expect(queue.body).toMatchObject({ workingDays: null, overdueBy: 0 });
    const timeline = await request(app)
      .get(`${APPLICATIONS}/${applicationId}/processing`)
      .set(owner.auth);
    expect(
      timeline.body.events.find((event: { number: string }) => event.number === '6442/3'),
    ).toMatchObject({ type: 'INVOICE', norm: null, overdueBy: 0 });

    expect((await create({ invoiceDate: '2026-11-05' })).body.error.details.fieldErrors).toEqual({
      invoiceDate: [expect.stringMatching(/^Дата розрахунку не може бути раніше дати узгодження/)],
    });
    expect((await create({ works: [] })).status).toBe(400);
    expect(
      (await create({ works: [{ group: 'TIE_IN', name: 'Врізання', amount: 0 }] })).status,
    ).toBe(400);
  });

  it('takes several works of a group, and the earthworks permits only underground', async () => {
    await addProject();
    const geodesy = { group: 'EARTHWORKS', name: 'Нанесення геодезії', amount: 1000 };
    const twice = await create({
      works: [...works, { group: 'TIE_IN', name: 'Врізання', amount: 1 }],
    });
    expect(twice.body.totals).toMatchObject({ TIE_IN: 121793.51 });
    const res = await create({ works: [...works, geodesy] });
    expect(res.body.totals).toMatchObject({ EARTHWORKS: 1000, total: 2577172.79 });

    await TechnicalConditions.updateOne({}, { connectionPoint: 'ABOVE_GROUND' });
    // Above ground there are no earthworks: no permit of any kind.
    const permit = {
      group: 'EARTHWORKS',
      name: 'Отримання дозволу на земляні роботи',
      amount: 500,
    };
    for (const work of [geodesy, permit]) {
      const above = await create({ works: [...works, work] });
      expect(above.body.error.details.fieldErrors).toEqual({
        works: ['Дозволи на земляні роботи — лише коли точка приєднання — підземний газопровід'],
      });
    }
  });

  it('is made without a number; the number is added when the accounts department gives it', async () => {
    await addProject();
    const res = await create({ invoiceNumber: '  ' });
    expect(res.body).toMatchObject({ invoiceNumber: null, version: 1 });
    expect(
      await ApplicationChange.exists({ 'document.kind': 'INVOICE', 'document.number': 'б/н' }),
    ).toBeTruthy();

    const numbered = await request(app)
      .patch(url(`/${res.body.id}`))
      .set(owner.auth)
      .send({
        version: 1,
        invoiceNumber: '6442/1',
        agreementNumber: 1,
        invoiceDate: '2026-11-20',
        comment: '  Оплата частинами ',
        works,
      });
    expect(numbered.body).toMatchObject({
      invoiceNumber: '6442/1',
      comment: 'Оплата частинами',
      version: 2,
    });
    const change = (await AuditLog.findOne({ action: 'INVOICE_UPDATED' }).lean())!;
    expect(change.details).toMatchObject({
      changes: [
        { field: 'invoiceNumber', from: null, to: '6442/1' },
        { field: 'comment', from: null, to: 'Оплата частинами' },
      ],
    });
  });

  it('changes the invoice the user saw, journalling the total', async () => {
    await addProject();
    const { id } = (await create()).body;
    const edit = await request(app)
      .patch(url(`/${id}`))
      .set(owner.auth)
      .send({
        version: 1,
        invoiceNumber: '6442/1',
        agreementNumber: 1,
        invoiceDate: '2026-11-20',
        works: [{ group: 'TIE_IN', name: 'Врізання', amount: 100 }],
      });
    expect(edit.body).toMatchObject({ totals: { total: 100 }, version: 2 });
    const change = (await AuditLog.findOne({ action: 'INVOICE_UPDATED' }).lean())!;
    expect(change.details).toMatchObject({
      changes: [{ field: 'works', from: expect.stringMatching(/2\s576\s172,79 грн/) }],
    });
    const stale = await request(app)
      .patch(url(`/${id}`))
      .set(owner.auth)
      .send({
        version: 1,
        invoiceNumber: 'x',
        agreementNumber: 1,
        invoiceDate: '2026-11-20',
        works,
      });
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
  });

  it('keeps the basis document, PDF only; the scan is gone', async () => {
    await addProject();
    const { id } = (await create()).body;
    const put = (kind: string, file: Buffer, name: string) =>
      request(app)
        .put(url(`/${id}/files/${kind}`))
        .set(owner.auth)
        .attach('scan', file, { filename: name, contentType: 'application/pdf' });

    expect((await put('scan', pdf('р'), 'Розрахунок.pdf')).status).toBe(400);
    expect((await put('basis', pdf('п'), 'Підстава.pdf')).body.basis).toMatchObject({
      name: 'Підстава.pdf',
    });
    expect((await put('basis', Buffer.from('not a pdf'), 'x.pdf')).body.error.code).toBe(
      'SCAN_NOT_PDF',
    );
    expect((await put('other', pdf('x'), 'x.pdf')).status).toBe(400);
    const first = (await Invoice.findById(id).lean())!.basis!.fileId;
    await put('basis', pdf('п2'), 'Підстава 2.pdf');
    expect(existsSync(scanPath(first))).toBe(false);
    const file = await request(app)
      .get(url(`/${id}/files/basis`))
      .set(owner.auth);
    expect(file.headers['content-type']).toBe('application/pdf');
  });

  it('drops the scans saved before 2026-11-22 with their files, the basis stays', async () => {
    await addProject();
    const { id } = (await create()).body;
    await request(app)
      .put(url(`/${id}/files/basis`))
      .set(owner.auth)
      .attach('scan', pdf('п'), { filename: 'п.pdf', contentType: 'application/pdf' });
    const temp = path.join(tmpdir(), `invoice-scan-${Date.now()}.pdf`);
    await writeFile(temp, pdf('р'));
    const fileId = await storeScan(temp, 'pdf');
    await Invoice.collection.updateOne(
      { _id: (await Invoice.findById(id))!._id },
      { $set: { scan: { fileId, name: 'р.pdf', size: 1, uploadedAt: new Date() } } },
    );

    expect(await dropInvoiceScans()).toBe(1);
    expect(existsSync(scanPath(fileId))).toBe(false);
    const row = (await Invoice.collection.findOne({}))!;
    expect(row).not.toHaveProperty('scan');
    expect(row.basis).toMatchObject({ name: 'п.pdf' });
    expect(await dropInvoiceScans()).toBe(0);
  });

  it("is made from a queue's estimate, one valid per queue (2026-12-13)", async () => {
    await addProject();
    const estimate = (queue: number) =>
      request(app)
        .post(`${APPLICATIONS}/${applicationId}/estimates`)
        .set(owner.auth)
        .send({ queue, amount: '1 000' });
    // No estimates yet: the calculation needs none (as before).
    const before = await create();
    expect(before.body.estimateQueue).toBeNull();

    await estimate(1);
    await estimate(2);
    const fields = async (body: Record<string, unknown>) =>
      (await create(body)).body.error.details.fieldErrors;
    expect(await fields({ agreementNumber: 2 })).toEqual({
      estimateQueue: ['Оберіть кошторис черги'],
    });
    expect(await fields({ agreementNumber: 2, estimateQueue: 3 })).toEqual({
      estimateQueue: ['Кошторису черги № 3 немає в проєкті'],
    });
    const second = await create({ agreementNumber: 2, estimateQueue: '2' });
    expect(second.status).toBe(201);
    expect(second.body.estimateQueue).toBe(2);
    const taken = await create({ agreementNumber: 3, estimateQueue: 2 });
    expect(taken.body.error.code).toBe('DOCUMENT_TAKEN');

    // The calculation before the queues gets one when it is changed; not a taken one.
    const change = (estimateQueue: number | null) =>
      request(app)
        .patch(url(`/${before.body.id}`))
        .set(owner.auth)
        .send({
          invoiceNumber: '6442/1',
          agreementNumber: 1,
          invoiceDate: '2026-11-20',
          works,
          estimateQueue,
          version: 1,
        });
    expect((await change(null)).body.error.details.fieldErrors.estimateQueue).toEqual([
      'Оберіть кошторис черги',
    ]);
    expect((await change(2)).body.error.code).toBe('DOCUMENT_TAKEN');
    const changed = await change(1);
    expect(changed.body).toMatchObject({ estimateQueue: 1, version: 2 });
    expect(
      await ApplicationChange.exists({ 'changes.field': 'estimateQueue', 'changes.to': 1 }),
    ).toBeTruthy();

    // Cancelled, the queue is free; the cancelled one is not restored while another stands.
    await request(app)
      .post(url(`/${second.body.id}/cancel`))
      .set(owner.auth)
      .send({ reason: 'Помилка', version: 1 });
    expect((await create({ agreementNumber: 2, estimateQueue: 2 })).status).toBe(201);
    const restored = await request(app)
      .post(url(`/${second.body.id}/restore`))
      .set(admin.auth)
      .send({ version: 2 });
    expect(restored.body.error.code).toBe('DOCUMENT_TAKEN');
  });

  it('is cancelled with a reason, restored and deleted by an admin only, and goes with its application', async () => {
    await addProject();
    const { id } = (await create()).body;
    await request(app)
      .put(url(`/${id}/files/basis`))
      .set(owner.auth)
      .attach('scan', pdf('п'), { filename: 'п.pdf', contentType: 'application/pdf' });

    const cancelled = await request(app)
      .post(url(`/${id}/cancel`))
      .set(owner.auth)
      .send({ reason: 'Помилка в сумі', version: 1 });
    expect(cancelled.body.cancellation).toMatchObject({ reason: 'Помилка в сумі' });
    const restore = (who: ApiSession) =>
      request(app)
        .post(url(`/${id}/restore`))
        .set(who.auth)
        .send({ version: 2 });
    expect((await restore(owner)).status).toBe(403);
    expect((await restore(admin)).body).toMatchObject({ cancellation: null, version: 3 });

    const file = (await Invoice.findById(id).lean())!.basis!.fileId;
    expect(
      (
        await request(app)
          .delete(`${APPLICATIONS}/${applicationId}`)
          .query({ version: 1 })
          .set(admin.auth)
      ).status,
    ).toBe(204);
    expect(await Invoice.countDocuments()).toBe(0);
    expect(existsSync(scanPath(file))).toBe(false);
  });
});
