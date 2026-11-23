import { existsSync } from 'node:fs';
import { formatHryvnias } from '@tu-registry/shared';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app';
import {
  APPLICATIONS,
  type ApiSession,
  registerApplication,
  signedInWithAuth,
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
      await request(app).post(appUrl('/contracts')).set(owner.auth).send({
        contractNumber,
        contractDate: '2026-11-16',
        department: 'ODESA',
        customer: 'Франко Іван Якович',
        address: 'м. Одеса, вул. Лесі Українки, 34',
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
        tuNumber: '0032/ТУ',
        preparedDate: '2026-11-05',
        engineer: String(engineer._id),
        gasFlow: 2.5,
        connectionType: 'NON_STANDARD',
        gasPressure: 'LOW',
        connectionPoint: 'UNDERGROUND',
      });
    await request(app).post(appUrl('/projects')).set(owner.auth).send({
      approvalNumber: '86',
      approvalDate: '2026-11-06',
      designOrganization: 'ТОВ «Проєктбуд»',
    });
    invoiceId = await addInvoice();
    contractId = await addContract();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('takes its lines and sums from the calculation, 20% VAT on top', async () => {
    const res = await create();

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      invoiceId,
      agreementNumber: 1,
      contractId,
      contractNumber: '1-8',
      contractDate: '2026-11-16',
      // 1 000 + (200 + 50,50) + 30 + 20 = 1 300,50; VAT 260,10.
      totals: { net: 1300.5, vat: 260.1, total: 1560.6 },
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
      paidAmount: null,
      paidDate: null,
      scan: null,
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
        paidAmount: '1 200,12',
        paidDate: '2026-11-23',
      },
      { key: GEODESY, billNumber: '13', billDate: '' },
    ]);

    expect(saved.status).toBe(200);
    expect(saved.body.version).toBe(version + 1);
    expect(saved.body.lines[0]).toMatchObject({
      billNumber: '12',
      billDate: '2026-11-20',
      paidAmount: 1200.12,
      paidDate: '2026-11-23',
    });
    expect(saved.body.lines[2]).toMatchObject({ key: GEODESY, billNumber: '13', billDate: null });
    expect((await Bill.findById(id).lean())!.lines).toHaveLength(2);
    const change = (await AuditLog.findOne({ action: 'BILL_UPDATED' }).lean())!;
    expect(change.details).toMatchObject({
      changes: [
        {
          field: 'line:CONSTRUCTION',
          from: null,
          to: `№ 12 від 20.11.2026, оплачено ${formatHryvnias(1200.12)} 23.11.2026`,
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
      await errors([{ key: 'TIE_IN', billDate: '2026-11-20', paidDate: '2026-11-19' }]),
    ).toEqual({
      // Checked by the schema: the form shows it by the field itself.
      lines: ['Дата оплати не може бути раніше дати рахунку'],
    });
    expect((await patch([{ key: 'WORK_PLAN' }], version + 1)).body.error.code).toBe(
      'UNKNOWN_BILL_LINE',
    );
    expect((await patch([], version)).body.error.code).toBe('VERSION_CONFLICT');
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

    expect(bill.totals).toEqual({ net: 2280.5, vat: 456.1, total: 2736.6 });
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
      totals: { net: 1200, vat: 240, total: 1440 },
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

  it('goes with its application', async () => {
    await create();
    const current = (await request(app).get(appUrl('')).set(owner.auth)).body;
    await request(app)
      .delete(appUrl(`?version=${current.version}`))
      .set(admin.auth);
    expect(await Bill.countDocuments()).toBe(0);
  });
});
