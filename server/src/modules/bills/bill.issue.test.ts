import { nbuQrUrl } from '@tu-registry/shared';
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
import { Application } from '../applications/application.model';
import { ApplicationChange } from '../applications/applicationChange.model';
import { AuditLog } from '../audit/auditLog.model';
import { Engineer } from '../engineers/engineer.model';
import { Invoice } from '../invoices/invoice.model';
import { Counter } from '../numbering/counter.model';
import { ensureInitialSupplier } from '../supplier/supplier.service';

const app = createApp();

const works = [
  { group: 'CONSTRUCTION', name: 'Будівельно-монтажні роботи', amount: 1959.71 },
  { group: 'TIE_IN', name: 'Врізання', amount: 200 },
];

/** «Сформувати рахунок» (agreed 2026-12-20): the registry numbers the bills and keeps them. */
describe('bills made by the registry', () => {
  useTestDb();

  let owner: ApiSession;
  let elsewhere: ApiSession;
  let applicationId: string;
  let invoiceId: string;
  let contractId: string;
  let billId: string;
  let now: ReturnType<typeof vi.spyOn>;

  const appUrl = (path: string) => `${APPLICATIONS}/${applicationId}${path}`;
  const issue = (key: string, who = owner, id = billId) =>
    request(app)
      .post(appUrl(`/bills/${id}/lines/${encodeURIComponent(key)}/issue`))
      .set(who.auth);
  const bill = async () =>
    (await request(app).get(appUrl('/bills')).set(owner.auth)).body[0] as {
      version: number;
      lines: {
        key: string;
        billNumber: string | null;
        billDate: string | null;
        issue: Record<string, unknown> | null;
        issueOutdated: boolean;
      }[];
    };
  const line = async (key: string) => (await bill()).lines.find((row) => row.key === key)!;
  const save = async (lines: Record<string, unknown>[]) =>
    request(app)
      .patch(appUrl(`/bills/${billId}`))
      .set(owner.auth)
      .send({ invoiceId, contractId, version: (await bill()).version, lines });

  beforeEach(async () => {
    now = vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-11-02T09:00:00Z'));
    owner = await signedInWithAuth(app, { login: 'owner' });
    elsewhere = await signedInWithAuth(app, { login: 'elsewhere', department: 'RENI' });
    const admin = await signedInWithAuth(app, { login: 'boss', role: 'ADMIN' });
    applicationId = (await registerApplication(app, owner)).id;
    const engineer = await Engineer.create({
      fullName: 'Бойко Андрій',
      department: 'ODESA',
      createdBy: admin.user._id,
    });
    now.mockReturnValue(new Date('2026-12-21T09:00:00Z'));
    await request(app)
      .post(appUrl('/technical-conditions'))
      .set(owner.auth)
      .send({
        tuNumber: '32',
        objectName: 'Житловий будинок',
        functionalPurpose: 'Опалення',
        capacityLocation: 'Газопровід низького тиску',
        objectConnectionPoint: 'Вузол обліку на фасаді',
        meteringPoint: 'Лічильник на фасаді',
        preparedDate: '2026-11-05',
        engineer: String(engineer._id),
        gasFlow: 2.5,
        connectionType: 'NON_STANDARD',
        gasPressure: 'LOW',
        connectionPoint: 'ABOVE_GROUND',
      });
    await request(app)
      .post(appUrl('/projects'))
      .set(owner.auth)
      .send({
        approvalNumber: '86',
        approvalDate: '2026-11-06',
        designOrganizationId: await designOrganizationId(),
      });
    invoiceId = (
      await request(app)
        .post(appUrl('/invoices'))
        .set(owner.auth)
        .send({ agreementNumber: 1, invoiceDate: '2026-11-20', works })
    ).body.id;
    contractId = (
      await request(app)
        .post(appUrl('/contracts'))
        .set(owner.auth)
        .send({
          contractNumber: 'ДОГ.6615',
          contractDate: '2026-11-16',
          department: 'ODESA',
          customer: 'Франко Іван Якович',
          address: 'м. Одеса, вул. Лесі Українки, 34',
          ...NON_STANDARD_CONTRACT_TERMS,
        })
    ).body.id;
    billId = (
      await request(app).post(appUrl('/bills')).set(owner.auth).send({ invoiceId, contractId })
    ).body.id;
    await ensureInitialSupplier();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('numbers the line, dates it today and keeps what the bill says', async () => {
    const res = await issue('CONSTRUCTION');
    expect(res.status).toBe(200);
    const formed = res.body.lines.find((row: { key: string }) => row.key === 'CONSTRUCTION');
    expect(formed).toMatchObject({ billNumber: '1', billDate: '2026-12-21' });
    expect(formed.issue).toMatchObject({
      number: '1',
      date: '2026-12-21',
      amount: 1959.71,
      vat: 326.62,
      service:
        'Сплата за нестандартне приєднання до газових мереж (будівельно-монтажні роботи) ' +
        'за адресою: м. Київ, вул. Прикладна, 1',
      buyer: 'ТОВ «Приклад»',
      contractNumber: 'ДОГ.6615',
      supplier: { iban: 'UA943281680000000026008121614', edrpou: '03351208' },
      issuedBy: expect.any(String),
    });
    expect(formed.issue.purpose).toMatch(
      /^Оплата за рах\. № 1 від 21\.12\.2026 за нестандартне приєднання до газових мереж \(будівельно-монтажні роботи\), дог\. № ДОГ\.6615, у т\.ч\. ПДВ 326,62 грн/,
    );
    // The QR code takes the purpose as it is.
    expect(() =>
      nbuQrUrl({
        recipient: formed.issue.supplier.name,
        iban: formed.issue.supplier.iban,
        amount: formed.issue.amount,
        code: formed.issue.supplier.edrpou,
        purpose: formed.issue.purpose,
      }),
    ).not.toThrow();

    // Again: the same bill, no new number.
    const again = await issue('CONSTRUCTION');
    expect(again.body.lines[0].issue).toEqual(formed.issue);
    expect((await issue('TIE_IN')).body.lines[1]).toMatchObject({ billNumber: '2' });

    const history = await ApplicationChange.findOne({
      action: 'UPDATED',
      'document.kind': 'BILL',
    }).lean();
    expect(history?.changes).toEqual([
      { field: 'line:CONSTRUCTION', oldValue: null, newValue: '№ 1 від 21.12.2026' },
    ]);
    const audit = (await AuditLog.findOne({ action: 'BILL_FORMED' }).lean())!;
    expect(audit.details).toMatchObject({ line: 'Будівельно-монтажні роботи', billNumber: '1' });
    // No customer data in the audit.
    expect(JSON.stringify(audit.details)).not.toContain('Приклад');
  });

  it('makes the bill again once the calculation or the application changed: the same number', async () => {
    const first = (await issue('CONSTRUCTION')).body.lines.find(
      (row: { key: string }) => row.key === 'CONSTRUCTION',
    );
    expect(first.issueOutdated).toBe(false);
    // A second call while nothing changed: the same bill, no new version.
    const version = (await bill()).version;
    await issue('CONSTRUCTION');
    expect((await bill()).version).toBe(version);

    // A new sum in the calculation ages the bill.
    await Invoice.updateOne({}, { $set: { 'works.0.amountKopecks': 250_000 } });
    const aged = await line('CONSTRUCTION');
    expect(aged).toMatchObject({ issueOutdated: true });
    expect(aged.issue).toMatchObject({ amount: 1959.71 });

    const res = await issue('CONSTRUCTION');
    expect(res.status).toBe(200);
    const remade = res.body.lines.find((row: { key: string }) => row.key === 'CONSTRUCTION');
    expect(remade).toMatchObject({ billNumber: '1', billDate: '2026-12-21', issueOutdated: false });
    expect(remade.issue).toMatchObject({ number: '1', date: '2026-12-21', amount: 2500 });
    expect(remade.issue.purpose).toMatch(/^Оплата за рах\. № 1 від 21\.12\.2026/);
    const history = await ApplicationChange.findOne({
      'changes.field': 'issue:CONSTRUCTION',
    }).lean();
    expect(history?.changes).toEqual([
      expect.objectContaining({
        field: 'issue:CONSTRUCTION',
        oldValue: 'сформовано',
        newValue: 'сформовано заново зі змінами',
      }),
    ]);
    // The registry's number stays taken: the next line gets 2.
    const tieIn = (await issue('TIE_IN')).body.lines.find(
      (row: { key: string }) => row.key === 'TIE_IN',
    );
    expect(tieIn.billNumber).toBe('2');

    // The application's customer counts too.
    await Application.updateOne({}, { $set: { customer: 'Шевченко Тарас Григорович' } });
    expect((await line('TIE_IN')).issueOutdated).toBe(true);
  });

  it('skips the numbers typed in for the year, starts from 1 the next year', async () => {
    await save([{ key: 'TIE_IN', billNumber: '1', billDate: '2026-12-18', payments: [] }]);
    // A number of the year before is no obstacle.
    await Counter.create({ _id: 'bill:2025', lastSeq: 7 });
    expect((await issue('CONSTRUCTION')).body.lines[0].billNumber).toBe('2');

    now.mockReturnValue(new Date('2027-01-11T09:00:00Z'));
    const next = await request(app)
      .post(appUrl('/bills'))
      .set(owner.auth)
      .send({ invoiceId: await secondInvoice(), contractId });
    expect(next.status).toBe(201);
    const formed = await issue('CONSTRUCTION', owner, next.body.id);
    expect(formed.body.lines[0]).toMatchObject({ billNumber: '1', billDate: '2027-01-11' });
  });

  async function secondInvoice() {
    return (
      await request(app)
        .post(appUrl('/invoices'))
        .set(owner.auth)
        .send({ agreementNumber: 2, invoiceDate: '2026-12-21', works })
    ).body.id as string;
  }

  it('keeps the number the accounts department gave; fixes the number and date once made', async () => {
    await save([{ key: 'CONSTRUCTION', billNumber: '28297', billDate: null, payments: [] }]);
    const formed = await issue('CONSTRUCTION');
    expect(formed.body.lines[0]).toMatchObject({ billNumber: '28297', billDate: '2026-12-21' });
    expect(await Counter.exists({ _id: 'bill:2026' })).toBeNull();

    const changed = await save([
      { key: 'CONSTRUCTION', billNumber: '28298', billDate: '2026-12-21', payments: [] },
    ]);
    expect(changed.status).toBe(400);
    expect(changed.body.error.details.fieldErrors['lines.0.billNumber'][0]).toMatch(/сформовано/);

    // Payments go on as before; the bill made stays.
    const paid = await save([
      {
        key: 'CONSTRUCTION',
        billNumber: '28297',
        billDate: '2026-12-21',
        payments: [{ amount: 1959.71, date: '2026-12-21' }],
      },
    ]);
    expect(paid.status).toBe(200);
    expect((await line('CONSTRUCTION')).issue).toMatchObject({ number: '28297' });
  });

  it('refuses another department, a cancelled bill, an unknown line and no supplier', async () => {
    expect((await issue('CONSTRUCTION', elsewhere)).status).toBe(404);
    expect((await issue('EARTHWORKS:Немає')).status).toBe(409);

    await Promise.resolve();
    const { Supplier } = await import('../supplier/supplier.model');
    await Supplier.deleteMany({});
    const missing = await issue('CONSTRUCTION');
    expect(missing.status).toBe(409);
    expect(missing.body.error.code).toBe('NO_SUPPLIER');
    await ensureInitialSupplier();

    await request(app)
      .post(appUrl(`/bills/${billId}/cancel`))
      .set(owner.auth)
      .send({ reason: 'Помилка', version: (await bill()).version });
    expect((await issue('CONSTRUCTION')).status).toBe(409);
    expect(await Counter.exists({ _id: 'bill:2026' })).toBeNull();
  });
});
