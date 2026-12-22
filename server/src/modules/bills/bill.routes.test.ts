import { existsSync } from 'node:fs';
import { formatHryvnias } from '@tu-registry/shared';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app';
import {
  APPLICATIONS,
  type ApiSession,
  designOrganizationId,
  registerApplication,
  signedInWithAuth,
  NON_STANDARD_CONTRACT_TERMS,
} from '../../test/applications';
import { useTestDb } from '../../test/db';
import { clock } from '../../utils/clock';
import { ApplicationChange } from '../applications/applicationChange.model';
import { AuditLog } from '../audit/auditLog.model';
import { Engineer } from '../engineers/engineer.model';
import { scanPath } from '../scans/scan.storage';
import { Bill } from './bill.model';

const app = createApp();
const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);

const GEODESY = 'EARTHWORKS:Нанесення геодезії';
const PERMIT = 'EARTHWORKS:Дозвіл на порушення благоустрою';
const works = [
  { group: 'CONSTRUCTION', name: 'Будівельно-монтажні роботи', amount: 1000 },
  { group: 'TIE_IN', name: 'Врізання', amount: 200 },
  { group: 'WORK_PLAN', name: 'Пуск та наладка ШРП', amount: 50.5 },
  { group: 'EARTHWORKS', name: 'Нанесення геодезії', amount: 30 },
  { group: 'EARTHWORKS', name: 'Дозвіл на порушення благоустрою', amount: 20 },
];

describe('bills', () => {
  useTestDb();

  let owner: ApiSession;
  let elsewhere: ApiSession;
  let admin: ApiSession;
  let applicationId: string;
  let invoiceId: string;
  let contractId: string;

  const appUrl = (path: string) => `${APPLICATIONS}/${applicationId}${path}`;
  const url = (path = '') => appUrl(`/bills${path}`);
  const addInvoice = async (body: Record<string, unknown> = {}) =>
    (
      await request(app)
        .post(appUrl('/invoices'))
        .set(owner.auth)
        .send({ agreementNumber: 1, invoiceDate: '2026-11-20', works, ...body })
    ).body.id as string;
  const addContract = async (contractNumber = '1-8') =>
    (
      await request(app)
        .post(appUrl('/contracts'))
        .set(owner.auth)
        .send({
          contractNumber,
          contractDate: '2026-11-16',
          department: 'ODESA',
          customer: 'Франко Іван Якович',
          address: 'м. Одеса, вул. Лесі Українки, 34',
          ...NON_STANDARD_CONTRACT_TERMS,
        })
    ).body.id as string;
  const create = (body: Record<string, unknown> = {}, who = owner) =>
    request(app)
      .post(url())
      .set(who.auth)
      .send({ invoiceId, contractId, ...body });

  beforeEach(async () => {
    // Registered on 02.11.2026: TU of 05.11, project of 06.11, contract of 16.11, the
    // calculation of 20.11; today Monday 23.11.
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
      .post(appUrl('/technical-conditions'))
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
    await request(app)
      .post(appUrl('/projects'))
      .set(owner.auth)
      .send({
        approvalNumber: '86',
        approvalDate: '2026-11-06',
        designOrganizationId: await designOrganizationId(),
      });
    invoiceId = await addInvoice();
    contractId = await addContract();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('moves the stage: project, bill issued, paid; back when cancelled (2026-11-26)', async () => {
    const stage = async () =>
      (await request(app).get(appUrl('')).set(owner.auth)).body.stage as string;
    expect(await stage()).toBe('PROJECT_APPROVED');

    const { id, version } = (await create()).body;
    expect(await stage()).toBe('BILL_ISSUED');

    const paid = (amounts: number[], v: number) =>
      request(app)
        .patch(url(`/${id}`))
        .set(owner.auth)
        .send({
          invoiceId,
          contractId,
          version: v,
          lines: ['CONSTRUCTION', 'TIE_IN', GEODESY, PERMIT].map((key, index) => ({
            key,
            payments: [{ amount: amounts[index], date: '2026-11-20' }],
          })),
        });
    // One line short by a kopeck: not paid yet.
    expect((await paid([1000, 250.49, 30, 20], version)).status).toBe(200);
    expect(await stage()).toBe('BILL_ISSUED');
    // Paid in parts (2026-12-01): the line's payments add up.
    const parts = await request(app)
      .patch(url(`/${id}`))
      .set(owner.auth)
      .send({
        invoiceId,
        contractId,
        version: version + 1,
        lines: [
          { key: 'CONSTRUCTION', payments: [{ amount: 1000, date: '2026-11-20' }] },
          {
            key: 'TIE_IN',
            payments: [
              { amount: 200, date: '2026-11-19' },
              { amount: 50.5, date: '2026-11-20' },
            ],
          },
          { key: GEODESY, payments: [{ amount: 30, date: '2026-11-20' }] },
        ],
      });
    expect(parts.body.lines[1]).toMatchObject({ paid: 250.5 });
    expect(parts.body.lines[1].payments).toHaveLength(2);
    // The permit is not paid yet.
    expect(await stage()).toBe('BILL_ISSUED');
    expect((await paid([1000, 250.5, 30, 25], version + 2)).status).toBe(200);
    expect(await stage()).toBe('PAID');

    await request(app)
      .post(url(`/${id}/cancel`))
      .set(owner.auth)
      .send({ reason: 'Помилка', version: version + 3 });
    expect(await stage()).toBe('PROJECT_APPROVED');
  });

  it('takes its lines and sums from the calculation; the 20% VAT is in them', async () => {
    const res = await create();

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      invoiceId,
      agreementNumber: 1,
      contractId,
      contractNumber: '1-8',
      contractDate: '2026-11-16',
      // 1 000 + (200 + 50,50) + 30 + 20 = 1 300,50, the VAT in it 216,75.
      totals: { net: 1083.75, vat: 216.75, total: 1300.5 },
    });
    expect(
      res.body.lines.map((line: { key: string; name: string; amount: number }) => [
        line.name,
        line.amount,
      ]),
    ).toEqual([
      ['Будівельно-монтажні роботи', 1000],
      ['Врізання', 250.5],
      ['Нанесення геодезії', 30],
      ['Дозвіл на порушення благоустрою', 20],
    ]);
    expect(res.body.lines[0]).toMatchObject({
      billNumber: null,
      billDate: null,
      scan: null,
      payments: [],
      paid: 0,
    });
    expect((await request(app).get(url()).set(elsewhere.auth)).status).toBe(404);
    expect((await request(app).get(url()).set(owner.auth)).body).toHaveLength(1);
    expect(await ApplicationChange.exists({ 'document.kind': 'BILL' })).toBeTruthy();
    const audit = (await AuditLog.findOne({ action: 'BILL_CREATED' }).lean())!;
    expect(audit.details).toMatchObject({ agreement: 'дод. угода № 1', contractNumber: '1-8' });
  });

  it('keeps one valid bill per agreement; the calculation and the contract must be valid', async () => {
    const first = (await create()).body;
    expect((await create()).body.error.code).toBe('DOCUMENT_TAKEN');

    await request(app)
      .post(url(`/${first.id}/cancel`))
      .set(owner.auth)
      .send({ reason: 'Помилка в даних', version: first.version });
    const second = await create();
    expect(second.status).toBe(201);
    // Restoring the first would make two valid bills to one agreement.
    const restored = await request(app)
      .post(url(`/${first.id}/restore`))
      .set(admin.auth)
      .send({ version: first.version + 1 });
    expect(restored.body.error.code).toBe('DOCUMENT_TAKEN');

    expect((await create({ invoiceId: contractId })).body.error.code).toBe('NO_INVOICE');
    expect((await create({ contractId: invoiceId })).body.error.code).toBe('NO_CONTRACT');
    expect((await create({ contractId: 'nope' })).status).toBe(400);
  });

  it('saves the numbers, dates and payments of each line, checking the dates', async () => {
    const { id, version } = (await create()).body;
    const patch = (lines: Record<string, unknown>[], v = version) =>
      request(app)
        .patch(url(`/${id}`))
        .set(owner.auth)
        .send({ invoiceId, contractId, version: v, lines });

    const saved = await patch([
      {
        key: 'CONSTRUCTION',
        billNumber: '12',
        billDate: '2026-11-20',
        payments: [
          { amount: '1 000,12', date: '2026-11-20' },
          { amount: '200', date: '2026-11-23' },
        ],
      },
      { key: GEODESY, billNumber: '13', billDate: '' },
    ]);

    expect(saved.status).toBe(200);
    expect(saved.body.version).toBe(version + 1);
    expect(saved.body.lines[0]).toMatchObject({
      billNumber: '12',
      billDate: '2026-11-20',
      payments: [
        { id: expect.any(String), amount: 1000.12, date: '2026-11-20', receipt: null },
        { id: expect.any(String), amount: 200, date: '2026-11-23', receipt: null },
      ],
      paid: 1200.12,
    });
    expect(saved.body.lines[2]).toMatchObject({ key: GEODESY, billNumber: '13', billDate: null });
    expect((await Bill.findById(id).lean())!.lines).toHaveLength(2);
    const change = (await AuditLog.findOne({ action: 'BILL_UPDATED' }).lean())!;
    expect(change.details).toMatchObject({
      changes: [
        {
          field: 'line:CONSTRUCTION',
          from: null,
          to: `№ 12 від 20.11.2026, оплачено ${formatHryvnias(1000.12)} 20.11.2026; ${formatHryvnias(200)} 23.11.2026`,
        },
        { field: `line:${GEODESY}`, from: null, to: '№ 13' },
      ],
    });

    const errors = async (lines: Record<string, unknown>[]) =>
      (await patch(lines, version + 1)).body.error.details.fieldErrors;
    expect(await errors([{ key: 'TIE_IN', billDate: '2026-11-24' }])).toEqual({
      'lines.0.billDate': ['Дата рахунку не може бути в майбутньому'],
    });
    expect(await errors([{ key: 'TIE_IN', billDate: '2026-11-21' }])).toEqual({
      'lines.0.billDate': [expect.stringContaining('Неробочий день')],
    });
    expect(
      await errors([
        { key: 'TIE_IN', billDate: '2026-11-20', payments: [{ amount: 1, date: '2026-11-19' }] },
      ]),
    ).toEqual({
      // Checked by the schema: the form shows it by the field itself.
      lines: ['Дата оплати не може бути раніше дати рахунку'],
    });
    expect(
      await errors([{ key: 'TIE_IN', payments: [{ amount: 1, date: '2026-11-24' }] }]),
    ).toEqual({ 'lines.0.payments.0.date': ['Дата оплати не може бути в майбутньому'] });
    expect(
      (
        await patch(
          [{ key: 'TIE_IN', payments: [{ id: 'a'.repeat(24), amount: 1, date: '2026-11-20' }] }],
          version + 1,
        )
      ).body.error.code,
    ).toBe('UNKNOWN_BILL_PAYMENT');
    expect((await patch([{ key: 'WORK_PLAN' }], version + 1)).body.error.code).toBe(
      'UNKNOWN_BILL_LINE',
    );
    expect((await patch([], version)).body.error.code).toBe('VERSION_CONFLICT');
    // The customer may pay on a day off (2026-11-26); the bill itself is dated on a working day.
    const dayOff = await patch(
      [{ key: 'TIE_IN', billDate: '2026-11-20', payments: [{ amount: 10, date: '2026-11-21' }] }],
      version + 1,
    );
    expect(dayOff.status).toBe(200);
    expect(
      dayOff.body.lines.find((line: { key: string }) => line.key === 'TIE_IN').payments[0].date,
    ).toBe('2026-11-21');
  });

  it('follows the calculation; a work dropped from it keeps its data, without a sum', async () => {
    const { id, version } = (await create()).body;
    await request(app)
      .patch(url(`/${id}`))
      .set(owner.auth)
      .send({ invoiceId, contractId, version, lines: [{ key: PERMIT, billNumber: '7' }] });
    const invoice = (await request(app).get(appUrl('/invoices')).set(owner.auth)).body[0];
    await request(app)
      .patch(appUrl(`/invoices/${invoiceId}`))
      .set(owner.auth)
      .send({
        agreementNumber: 1,
        invoiceDate: '2026-11-20',
        version: invoice.version,
        works: works
          .filter((work) => !PERMIT.endsWith(work.name))
          .map((work) => (work.group === 'CONSTRUCTION' ? { ...work, amount: 2000 } : work)),
      });

    const bill = (await request(app).get(url()).set(owner.auth)).body[0];

    expect(bill.totals).toEqual({ net: 1900.42, vat: 380.08, total: 2280.5 });
    expect(bill.lines.at(-1)).toMatchObject({ key: PERMIT, amount: null, billNumber: '7' });
  });

  it('moves to another agreement and contract', async () => {
    const { id, version } = (await create()).body;
    const second = await addInvoice({ agreementNumber: 2, works: works.slice(0, 2) });
    const contract = await addContract('2-8');

    const moved = await request(app)
      .patch(url(`/${id}`))
      .set(owner.auth)
      .send({ invoiceId: second, contractId: contract, version, lines: [] });

    expect(moved.body).toMatchObject({
      agreementNumber: 2,
      contractNumber: '2-8',
      totals: { net: 1000, vat: 200, total: 1200 },
    });
    const change = (await AuditLog.findOne({ action: 'BILL_UPDATED' }).lean())!;
    expect(change.details).toMatchObject({
      changes: [
        { field: 'contract', from: '1-8', to: '2-8' },
        { field: 'invoice', from: 'дод. угода № 1', to: 'дод. угода № 2' },
      ],
    });
  });

  it('keeps a scan per line, PDF only; cancelled bills keep theirs; deleting removes them', async () => {
    const { id } = (await create()).body;
    const scanUrl = (key: string) => url(`/${id}/lines/${encodeURIComponent(key)}/scan`);
    const put = (key: string, file: Buffer) =>
      request(app)
        .put(scanUrl(key))
        .set(owner.auth)
        .attach('scan', file, { filename: 'Рахунок.pdf', contentType: 'application/pdf' });

    const withScan = await put(GEODESY, pdf('р'));
    expect(withScan.status).toBe(200);
    expect(withScan.body.lines[2].scan).toMatchObject({ name: 'Рахунок.pdf' });
    expect((await put(GEODESY, Buffer.from('not a pdf'))).body.error.code).toBe('SCAN_NOT_PDF');
    expect((await put('WORK_PLAN', pdf('р'))).status).toBe(404);
    const file = await request(app).get(scanUrl(GEODESY)).set(owner.auth);
    expect(file.status).toBe(200);
    expect(file.body.toString()).toContain('%PDF-');

    // Saving the lines keeps the scan, even of a line with nothing else entered.
    const saved = await request(app)
      .patch(url(`/${id}`))
      .set(owner.auth)
      .send({ invoiceId, contractId, version: withScan.body.version, lines: [] });
    expect(saved.body.lines[2].scan).toMatchObject({ name: 'Рахунок.pdf' });

    const removed = await request(app).delete(scanUrl(GEODESY)).set(owner.auth);
    expect(removed.body.lines[2].scan).toBeNull();
    expect((await Bill.findById(id).lean())!.lines).toHaveLength(0);

    const again = await put('CONSTRUCTION', pdf('б'));
    const { fileId } = (await Bill.findById(id).lean())!.lines[0]!.scan!;
    await request(app)
      .post(url(`/${id}/cancel`))
      .set(owner.auth)
      .send({ reason: 'Помилка', version: again.body.version });
    expect((await put('CONSTRUCTION', pdf('в'))).body.error.code).toBe('DOCUMENT_CANCELLED');
    expect((await request(app).get(scanUrl('CONSTRUCTION')).set(owner.auth)).status).toBe(200);

    expect(
      (
        await request(app)
          .delete(url(`/${id}?version=${again.body.version + 1}`))
          .set(owner.auth)
      ).status,
    ).toBe(403);
    const deleted = await request(app)
      .delete(url(`/${id}?version=${again.body.version + 1}`))
      .set(admin.auth);
    expect(deleted.status).toBe(204);
    expect(existsSync(scanPath(fileId))).toBe(false);
    expect(await AuditLog.exists({ action: 'BILL_DELETED' })).toBeTruthy();
  });

  it('keeps a receipt for each payment, apart from the bill scan (2026-12-01)', async () => {
    const { id, version } = (await create()).body;
    const scanUrl = url(`/${id}/lines/CONSTRUCTION/scan`);
    const put = (path: string, name: string) =>
      request(app)
        .put(path)
        .set(owner.auth)
        .attach('scan', pdf(name), { filename: `${name}.pdf`, contentType: 'application/pdf' });
    const payments = [
      { amount: 600, date: '2026-11-20' },
      { amount: 400, date: '2026-11-23' },
    ];
    const saved = await request(app)
      .patch(url(`/${id}`))
      .set(owner.auth)
      .send({ invoiceId, contractId, version, lines: [{ key: 'CONSTRUCTION', payments }] });
    const [first, second] = saved.body.lines[0].payments as { id: string }[];
    const receiptUrl = (pid: string) => url(`/${id}/lines/CONSTRUCTION/payments/${pid}/receipt`);

    await put(scanUrl, 'Рахунок');
    await put(receiptUrl(first!.id), 'Квитанція 1');
    const both = await put(receiptUrl(second!.id), 'Квитанція 2');
    expect(both.status).toBe(200);
    expect(both.body.lines[0].scan).toMatchObject({ name: 'Рахунок.pdf' });
    expect(
      both.body.lines[0].payments.map((p: { receipt: { name: string } }) => p.receipt.name),
    ).toEqual(['Квитанція 1.pdf', 'Квитанція 2.pdf']);
    expect(
      (await request(app).get(receiptUrl(second!.id)).set(owner.auth)).body.toString(),
    ).toContain('Квитанція 2');
    // No such payment.
    expect((await put(receiptUrl('b'.repeat(24)), 'Фото')).status).toBe(404);
    expect(
      await ApplicationChange.exists({ 'changes.field': 'receipt:CONSTRUCTION' }),
    ).toBeTruthy();

    // A payment removed takes its receipt with it; the one kept keeps its own.
    const files = () =>
      Bill.findById(id)
        .lean()
        .then((bill) => bill!.lines[0]!.payments.map((payment) => payment.receipt!.fileId));
    const [, dropped] = await files();
    const kept = await request(app)
      .patch(url(`/${id}`))
      .set(owner.auth)
      .send({
        invoiceId,
        contractId,
        version: both.body.version,
        lines: [{ key: 'CONSTRUCTION', payments: [{ ...payments[0], id: first!.id }] }],
      });
    expect(kept.status).toBe(200);
    expect(kept.body.lines[0].payments).toEqual([
      expect.objectContaining({
        id: first!.id,
        receipt: expect.objectContaining({ name: 'Квитанція 1.pdf' }),
      }),
    ]);
    expect(existsSync(scanPath(dropped!))).toBe(false);

    const removed = await request(app).delete(receiptUrl(first!.id)).set(owner.auth);
    expect(removed.body.lines[0].payments[0].receipt).toBeNull();
    expect(removed.body.lines[0].scan).toMatchObject({ name: 'Рахунок.pdf' });
  });

  it('bills a standard connection by its calculation: one line, its one sum (2026-12-01)', async () => {
    // Another application, with standard TU: no project, no agreement.
    // Registered on 02.11.2026 too.
    vi.mocked(clock.now).mockReturnValueOnce(new Date('2026-11-02T09:00:00Z'));
    applicationId = (await registerApplication(app, owner)).id;
    await request(app)
      .post(appUrl('/technical-conditions'))
      .set(owner.auth)
      .send({
        tuNumber: '33',
        objectName: 'Житловий будинок',
        functionalPurpose: 'Опалення, гаряче водопостачання, приготування їжі',
        capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
        objectConnectionPoint: 'Вузол обліку на фасаді будинку',
        meteringPoint: 'Лічильник на фасаді будинку',
        preparedDate: '2026-11-05',
        engineer: String((await Engineer.findOne().lean())!._id),
        gasFlow: 3.2,
        connectionType: 'STANDARD',
        gasPressure: 'LOW',
        connectionPoint: 'UNDERGROUND',
      });
    const standardId = await addContract('2-8');
    const stage = async () =>
      (await request(app).get(appUrl('')).set(owner.auth)).body.stage as string;

    // Not until the calculation is there.
    const early = await create({ invoiceId: null, contractId: standardId });
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('NO_INVOICE');
    const calculation = await request(app)
      .post(appUrl('/invoices/standard'))
      .set(owner.auth)
      .send({ amount: '18 450,60' });
    expect(calculation.status).toBe(201);

    const created = await create({ invoiceId: calculation.body.id, contractId: standardId });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      invoiceId: calculation.body.id,
      standard: true,
      agreementNumber: null,
      contractNumber: '2-8',
      lines: [{ key: 'STANDARD', name: 'Стандартне приєднання', amount: 18450.6 }],
      totals: { total: 18450.6, vat: 3075.1, net: 15375.5 },
    });
    expect(await stage()).toBe('BILL_ISSUED');
    // One bill per standard contract.
    expect(
      (await create({ invoiceId: calculation.body.id, contractId: standardId })).body.error.code,
    ).toBe('DOCUMENT_TAKEN');

    const paid = await request(app)
      .patch(url(`/${created.body.id}`))
      .set(owner.auth)
      .send({
        invoiceId: calculation.body.id,
        contractId: standardId,
        version: created.body.version,
        lines: [{ key: 'STANDARD', payments: [{ amount: 18450.6, date: '2026-11-20' }] }],
      });
    expect(paid.status).toBe(200);
    expect(await stage()).toBe('PAID');
    // The calculation's sum is the bill's: a larger one is not paid in full.
    await request(app)
      .patch(appUrl(`/invoices/${calculation.body.id}/standard`))
      .set(owner.auth)
      .send({ amount: '19 000', version: 1 });
    expect(await stage()).toBe('BILL_ISSUED');
    expect(
      (await ApplicationChange.findOne({ 'document.kind': 'BILL', action: 'UPDATED' }).lean())!
        .document,
    ).toMatchObject({ number: 'договору № 2-8' });
    expect(await AuditLog.findOne({ action: 'BILL_CREATED' }).lean()).toMatchObject({
      details: { agreement: 'договір № 2-8' },
    });
  });

  it('takes no standard calculation for a contract of another kind', async () => {
    // A works' calculation exists here (NON_STANDARD); a standard one is not made for it.
    const refused = await request(app)
      .post(appUrl('/invoices/standard'))
      .set(owner.auth)
      .send({ amount: '1 000' });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('NOT_STANDARD');
  });

  it('goes with its application', async () => {
    await create();
    const current = (await request(app).get(appUrl('')).set(owner.auth)).body;
    await request(app)
      .delete(appUrl(`?version=${current.version}`))
      .set(admin.auth);
    expect(await Bill.countDocuments()).toBe(0);
  });
});
