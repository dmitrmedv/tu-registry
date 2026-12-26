import { nbuQrUrl } from '@tu-registry/shared';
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
import { Supplier } from '../supplier/supplier.model';
import { TechnicalConditions } from '../technicalConditions/technicalConditions.model';
import { ensureInitialSupplier } from '../supplier/supplier.service';

const app = createApp();

/** «Сформувати рахунок» for the payment for the TU (2026-12-20), numbered with the bills. */
describe('the bill for the technical conditions made by the registry', () => {
  useTestDb();

  let owner: ApiSession;
  let elsewhere: ApiSession;
  let applicationId: string;
  let tuId: string;

  beforeEach(async () => {
    const now = vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-11-02T09:00:00Z'));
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
    tuId = (
      await request(app)
        .post(`${APPLICATIONS}/${applicationId}/technical-conditions`)
        .set(owner.auth)
        .send({
          tuNumber: '32',
          objectName: 'Житловий будинок',
          functionalPurpose: 'Опалення',
          capacityLocation: 'Газопровід низького тиску',
          objectConnectionPoint: 'Вузол обліку на фасаді',
          meteringPoint: 'Лічильник на фасаді',
          preparedDate: '2026-11-16',
          engineer: String(engineer._id),
          gasFlow: 2.5,
          connectionType: 'NON_STANDARD',
          gasPressure: 'LOW',
          connectionPoint: 'ABOVE_GROUND',
        })
    ).body.id;
    await ensureInitialSupplier();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const url = (path = '') =>
    `${APPLICATIONS}/${applicationId}/technical-conditions/${tuId}/payment${path}`;
  const save = (body: Record<string, unknown>) =>
    request(app)
      .put(url())
      .set(owner.auth)
      .send({ invoiceDate: '2026-12-18', amount: '1 200', ...body });
  const issue = (who = owner) => request(app).post(url('/issue')).set(who.auth);

  it('numbers an invoice left without a number, then makes and keeps its bill', async () => {
    const created = await save({ invoiceNumber: '' });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    expect(created.body.payment).toMatchObject({ invoiceNumber: '1', issue: null });

    const res = await issue();
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const made = res.body.payment.issue;
    expect(made).toMatchObject({
      number: '1',
      date: '2026-12-18',
      amount: 1200,
      vat: 200,
      service:
        'Сплата за видачу технічних умов № 32 на приєднання до газових мереж за адресою: ' +
        created.body.address,
      buyer: created.body.customer,
      contractNumber: null,
      supplier: { edrpou: '03351208', iban: 'UA943281680000000026008121614' },
    });
    // As the accounts department writes it, short (2026-12-20).
    expect(made.purpose).toBe(
      `рахунок № 1 від 18.12.2026, Підготовка ТУ № 32 від 16.11.26, ${created.body.customer}, ` +
        created.body.address,
    );
    expect(() =>
      nbuQrUrl({
        recipient: made.supplier.name,
        iban: made.supplier.iban,
        amount: made.amount,
        code: made.supplier.edrpou,
        purpose: made.purpose,
      }),
    ).not.toThrow();

    // A second call gives the same bill; the details changed since do not touch it.
    await Supplier.updateOne({}, { $set: { bank: 'Інший банк' } });
    const again = await issue();
    expect(again.body.payment.issue).toEqual(made);
    expect(again.body.payment.version).toBe(res.body.payment.version);

    expect(await ApplicationChange.countDocuments({ action: 'UPDATED' })).toBe(1);
    const audit = await AuditLog.findOne({ action: 'TU_PAYMENT_FORMED' }).lean();
    expect(audit?.details).toMatchObject({ invoiceNumber: '1', tuNumber: '32' });

    // The printed number and date stay; the payment is entered as before.
    const { version } = again.body.payment;
    const renumbered = await save({ invoiceNumber: '2', version });
    expect(renumbered.status).toBe(400);
    expect(renumbered.body.error.details.fieldErrors.invoiceNumber[0]).toMatch(/сформовано/);
    const redated = await save({ invoiceNumber: '1', invoiceDate: '2026-12-17', version });
    expect(redated.body.error.details.fieldErrors.invoiceDate[0]).toMatch(/сформовано/);
    const paid = await save({
      invoiceNumber: '1',
      version,
      paidDate: '2026-12-21',
      paidAmount: '1200',
    });
    expect(paid.status).toBe(200);
    expect(paid.body.payment.issue).toEqual(made);
  });

  it('makes the bill again with the changes, same number and date, once it says other', async () => {
    const created = await save({ invoiceNumber: '' });
    const first = (await issue()).body.payment;
    expect(first.issueOutdated).toBe(false);

    // The payment entered later does not age the bill; a new sum does.
    const paid = await save({
      invoiceNumber: '1',
      version: first.version,
      paidDate: '2026-12-21',
      paidAmount: '1200',
    });
    expect(paid.body.payment.issueOutdated).toBe(false);
    const changed = await save({
      invoiceNumber: '1',
      version: paid.body.payment.version,
      amount: '1 500',
      paidDate: '2026-12-21',
      paidAmount: '1200',
    });
    expect(changed.status).toBe(200);
    expect(changed.body.payment.issueOutdated).toBe(true);
    // Printed still as made until it is made again.
    expect(changed.body.payment.issue.amount).toBe(1200);

    const remade = (await issue()).body.payment;
    expect(remade.issueOutdated).toBe(false);
    expect(remade.issue).toMatchObject({ number: '1', date: '2026-12-18', amount: 1500, vat: 250 });
    expect(remade.issue.purpose).toMatch(/^рахунок № 1 від 18\.12\.2026, Підготовка ТУ № 32/);
    expect(remade.version).toBe(changed.body.payment.version + 1);
    expect(await AuditLog.countDocuments({ action: 'TU_PAYMENT_FORMED' })).toBe(2);

    // The conditions count too: another customer ages the bill.
    await TechnicalConditions.updateOne({}, { $set: { customer: 'Шевченко Тарас Григорович' } });
    const tu = await request(app)
      .get(`${APPLICATIONS}/${applicationId}/technical-conditions`)
      .set(owner.auth);
    expect(tu.body[0].payment.issueOutdated).toBe(true);
    const again = (await issue()).body.payment;
    expect(again.issue.buyer).toBe('Шевченко Тарас Григорович');
    expect(again.issue.number).toBe('1');
    expect(created.body.payment.invoiceNumber).toBe('1');
  });

  it('makes the bill for a third party that pays (2026-12-23)', async () => {
    const created = await save({ invoiceNumber: '', payer: ' ТОВ «Платник» ' });
    const { customer } = created.body;
    expect(created.body.payment.payer).toBe('ТОВ «Платник»');
    const first = (await issue()).body.payment;
    expect(first.issue.buyer).toBe('ТОВ «Платник»');
    expect(first.issue.purpose).toContain('ТОВ «Платник»');

    // The customer named is no third party: nothing of its own kept, the bill to make again.
    const back = await save({ invoiceNumber: '1', version: first.version, payer: customer });
    expect(back.body.payment).toMatchObject({ payer: null, issueOutdated: true });
    expect((await issue()).body.payment.issue.buyer).toBe(customer);

    // The name goes to the application's history, never to the audit.
    const change = { field: 'payer', oldValue: 'ТОВ «Платник»', newValue: null };
    const history = await ApplicationChange.find({ 'changes.field': 'payer' }).lean();
    expect(history.map((row) => row.changes)).toEqual([[expect.objectContaining(change)]]);
    const audit = await AuditLog.findOne({ action: 'TU_PAYMENT_UPDATED' }).lean();
    expect(audit?.details).toMatchObject({ changes: [{ field: 'payer' }] });
    expect(JSON.stringify(audit)).not.toContain('Платник');
  });

  it('shares the numbering with the bills and skips numbers typed in that year', async () => {
    // The accounts department's number, typed into this payment: kept, and skipped later.
    const typed = await save({ invoiceNumber: '1' });
    expect(typed.body.payment.invoiceNumber).toBe('1');
    const res = await issue();
    expect(res.body.payment.issue.number).toBe('1');

    // An invoice of the same year elsewhere, left without a number, takes the next free one.
    const other = (await registerApplication(app, owner)).id;
    const engineer = await Engineer.findOne().lean();
    const otherTu = (
      await request(app)
        .post(`${APPLICATIONS}/${other}/technical-conditions`)
        .set(owner.auth)
        .send({
          tuNumber: '33',
          objectName: 'Житловий будинок',
          functionalPurpose: 'Опалення',
          capacityLocation: 'Газопровід низького тиску',
          objectConnectionPoint: 'Вузол обліку на фасаді',
          meteringPoint: 'Лічильник на фасаді',
          preparedDate: '2026-12-21',
          engineer: String(engineer!._id),
          gasFlow: 2.5,
          connectionType: 'NON_STANDARD',
          gasPressure: 'LOW',
          connectionPoint: 'ABOVE_GROUND',
        })
    ).body.id;
    const next = await request(app)
      .put(`${APPLICATIONS}/${other}/technical-conditions/${otherTu}/payment`)
      .set(owner.auth)
      // Registered today: the invoice not before it.
      .send({ invoiceNumber: '', invoiceDate: '2026-12-21', amount: '500' });
    expect(next.status).toBe(200);
    expect(next.body.payment.invoiceNumber).toBe('2');
  });

  it('refuses: no payment, no details, another department, an empty number on a change', async () => {
    expect((await issue()).status).toBe(404);
    const created = await save({ invoiceNumber: '' });
    process.stderr.write(JSON.stringify(created.body) + '\n');
    expect((await issue(elsewhere)).status).toBe(404);
    const emptied = await save({ invoiceNumber: '', version: created.body.payment.version });
    expect(emptied.status).toBe(400);
    await Supplier.deleteMany({});
    const res = await issue();
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('NO_SUPPLIER');
  });
});
