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
import { Contract } from '../contracts/contract.model';
import { Agreement } from './agreement.model';

const app = createApp();

const works = [
  { group: 'CONSTRUCTION', name: 'Будівельно-монтажні роботи', amount: 1000 },
  { group: 'TIE_IN', name: 'Врізання', amount: 200.5 },
];

describe('additional agreements (2026-11-27)', () => {
  useTestDb();

  let owner: ApiSession;
  let elsewhere: ApiSession;
  let admin: ApiSession;
  let applicationId: string;
  let invoiceId: string;
  let contractId: string;

  const appUrl = (path: string) => `${APPLICATIONS}/${applicationId}${path}`;
  const url = (path = '') => appUrl(`/agreements${path}`);
  const addInvoice = async (body: Record<string, unknown> = {}) =>
    (
      await request(app)
        .post(appUrl('/invoices'))
        .set(owner.auth)
        .send({ agreementNumber: 1, invoiceDate: '2026-11-20', works, ...body })
    ).body.id as string;
  /** An agreement is drawn up on the calculation's bill to the contract (2026-12-12). */
  const addBill = (invoice: string, contract = contractId) =>
    request(app)
      .post(appUrl('/bills'))
      .set(owner.auth)
      .send({ invoiceId: invoice, contractId: contract, lines: [] });
  const fields = () => ({
    contractId,
    invoiceId,
    agreementNumber: 1,
    agreementDate: '2026-11-20',
    amount: 1200.5,
  });
  const create = (body: Record<string, unknown> = {}, who = owner) =>
    request(app)
      .post(url())
      .set(who.auth)
      .send({ ...fields(), ...body });

  beforeEach(async () => {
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
    contractId = (
      await request(app)
        .post(appUrl('/contracts'))
        .set(owner.auth)
        .send({
          contractNumber: '5476',
          contractDate: '2026-11-16',
          department: 'ODESA',
          customer: 'ТОВ «Приклад»',
          address: 'м. Одеса, вул. Інглезі, 14а',
          ...NON_STANDARD_CONTRACT_TERMS,
        })
    ).body.id as string;
    await addBill(invoiceId);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('adds an agreement with an empty term; journalled without customer data in the audit', async () => {
    const res = await create({
      customerParty: 'в особі директора Шевцової О.Б., що діє на підставі Статуту',
      customerDetails: 'IBAN UA00\nДиректор О. Шевцова',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      contractId,
      invoiceId,
      agreementNumber: 1,
      agreementDate: '2026-11-20',
      amount: 1200.5,
      term: null,
      customerDetails: 'IBAN UA00\nДиректор О. Шевцова',
      cancellation: null,
      version: 1,
    });
    expect((await Agreement.findById(res.body.id).lean())?.amountKopecks).toBe(120050);
    expect(await ApplicationChange.findOne({ 'document.kind': 'AGREEMENT' }).lean()).toMatchObject({
      action: 'CREATED',
      document: { number: '1' },
    });

    const changed = await request(app)
      .patch(url(`/${res.body.id}`))
      .set(owner.auth)
      .send({
        ...fields(),
        term: '2027-03-01',
        customerParty: 'інше',
        customerDetails: 'IBAN UA00\nДиректор О. Шевцова',
        version: 1,
      });
    expect(changed.status).toBe(200);
    expect(changed.body.term).toBe('2027-03-01');
    const audit = await AuditLog.findOne({ action: 'AGREEMENT_UPDATED' }).lean();
    expect(audit?.details).toMatchObject({
      agreement: 'дод. угода № 1',
      changes: [{ field: 'term', from: null, to: '01.03.2027' }, { field: 'customerParty' }],
    });

    const list = await request(app).get(url()).set(owner.auth);
    expect(list.body).toHaveLength(1);
  });

  it('copies the department’s default signer; a later change of it leaves the agreement as signed', async () => {
    const signer = {
      person: 'технічного директора Ладиги Максима Валентиновича',
      basis: 'довіреності №188 від «25» грудня 2025р.',
      position: 'Технічний директор\nАТ «Одесагаз»',
      name: 'М.В. Ладига',
      city: 'м. Одеса',
    };
    // The register of signers (2026-12-01): the department's default for agreements.
    const registered = await request(app)
      .post('/api/v1/signers')
      .set(admin.auth)
      .send({
        ...signer,
        department: 'ODESA',
        documents: ['AGREEMENT'],
        defaultFor: ['AGREEMENT'],
      });
    expect(registered.status).toBe(201);
    const setSigner = (value: Record<string, string>) =>
      request(app).patch(`/api/v1/signers/${registered.body.id}`).set(admin.auth).send(value);

    // No signer sent: the contract's department's.
    const { id, signer: copied } = (await create()).body;
    expect(copied).toEqual(signer);

    await setSigner({ ...signer, basis: 'довіреності №7 від «2» січня 2027р.' });
    const [kept] = (await request(app).get(url()).set(owner.auth)).body;
    expect(kept.signer.basis).toBe(signer.basis);

    // Changed in the agreement itself: journalled by its field.
    await request(app)
      .patch(url(`/${id}`))
      .set(owner.auth)
      .send({ ...fields(), signer: { ...signer, name: 'О.О. Іваненко' }, version: 1 });
    expect(
      (await ApplicationChange.findOne({ action: 'UPDATED', 'document.kind': 'AGREEMENT' }).lean())
        ?.changes,
    ).toEqual([
      expect.objectContaining({
        field: 'signer.name',
        oldValue: 'М.В. Ладига',
        newValue: 'О.О. Іваненко',
      }),
    ]);
  });

  it('checks the term, the date and that the documents are of the application', async () => {
    const early = await create({ term: '2026-11-19' });
    expect(early.status).toBe(400);
    expect(early.body.error.details.fieldErrors.term).toEqual([
      'Строк не може бути раніше дати додаткової угоди',
    ]);
    const future = await create({ agreementDate: '2026-11-30' });
    expect(future.body.error.details.fieldErrors.agreementDate[0]).toMatch(/в майбутньому/);
    const foreign = await create({ invoiceId: '0123456789abcdef01234567' });
    expect(foreign.body.error.details.fieldErrors.invoiceId[0]).toMatch(/Розрахунок не знайдено/);
  });

  it('is drawn up on the calculation’s bill to the contract (2026-12-12)', async () => {
    const unbilled = await addInvoice({ agreementNumber: 2 });
    const refused = await create({ invoiceId: unbilled });
    expect(refused.status).toBe(400);
    expect(refused.body.error.details.fieldErrors.invoiceId).toEqual([
      'До цього розрахунку за цим договором ще немає рахунку: додаткова угода складається на основі рахунку',
    ]);
    // The calculation's bill cancelled: none to draw up on.
    const { body: bills } = await request(app).get(appUrl('/bills')).set(owner.auth);
    await request(app)
      .post(appUrl(`/bills/${bills[0].id}/cancel`))
      .set(owner.auth)
      .send({ reason: 'Помилка', version: bills[0].version });
    expect((await create()).status).toBe(400);
    await addBill(invoiceId);
    expect((await create()).status).toBe(201);
    expect(await Agreement.countDocuments()).toBe(1);
  });

  it('is not made to a standard connection’s contract: its cost is in it (2026-12-01)', async () => {
    await Contract.updateOne({ _id: contractId }, { $set: { connectionType: 'STANDARD' } });
    const refused = await create();
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatchObject({
      code: 'STANDARD_CONNECTION',
      message: expect.stringMatching(/^До договору на стандартне приєднання додаткова угода/),
    });
    expect(await Agreement.countDocuments()).toBe(0);
  });

  it('one valid agreement per calculation and a number once per contract', async () => {
    const first = (await create()).body;
    const again = await create();
    expect(again.status).toBe(409);
    expect(again.body.error.details.fieldErrors.invoiceId).toBeDefined();

    const second = await addInvoice({ agreementNumber: 2 });
    await addBill(second);
    const taken = await create({ invoiceId: second });
    expect(taken.status).toBe(409);
    expect(taken.body.error.details.fieldErrors.agreementNumber).toEqual([
      'Додаткова угода № 1 до цього договору вже є',
    ]);
    expect((await create({ invoiceId: second, agreementNumber: 2 })).status).toBe(201);

    // Cancelled: its calculation and number are free again.
    await request(app)
      .post(url(`/${first.id}/cancel`))
      .set(owner.auth)
      .send({ reason: 'Помилка', version: 1 });
    expect((await create()).status).toBe(201);
  });

  it('a tripartite one on the same calculation names its payer; the bill goes to it (2026-11-29)', async () => {
    const regular = (await create()).body;
    expect(regular).toMatchObject({ kind: 'REGULAR', payer: null });
    const tripartite = (body: Record<string, unknown> = {}) =>
      create({ kind: 'TRIPARTITE', agreementNumber: 2, ...body });

    expect((await tripartite()).body.error.details.fieldErrors).toEqual({
      payer: ['Вкажіть платника за тристоронньою угодою'],
    });
    const made = await tripartite({ payer: 'ТОВ «Платник»', payerDetails: 'IBAN UA00' });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({
      kind: 'TRIPARTITE',
      agreementNumber: 2,
      payer: 'ТОВ «Платник»',
      payerDetails: 'IBAN UA00',
    });
    // One valid of each kind per calculation; the numbers are shared by both kinds.
    const again = await tripartite({ agreementNumber: 3, payer: 'Інший' });
    expect(again.status).toBe(409);
    expect(again.body.error.details.fieldErrors.invoiceId).toEqual([
      'На цей розрахунок уже є чинна тристороння додаткова угода',
    ]);
    expect((await create({ agreementNumber: 2 })).status).toBe(409);

    // The kind stays: it is not sent again; the payer is still required.
    const { id, version } = made.body;
    const change = (body: Record<string, unknown>) =>
      request(app)
        .patch(url(`/${id}`))
        .set(owner.auth)
        .send({ ...fields(), agreementNumber: 2, version, ...body });
    expect((await change({ kind: 'REGULAR', payer: 'X' })).status).toBe(400);
    expect((await change({ payer: '' })).body.error.details.fieldErrors.payer).toBeDefined();
    expect((await change({ payer: 'ТОВ «Новий платник»' })).body.payer).toBe('ТОВ «Новий платник»');
    const audit = (await AuditLog.findOne({ action: 'AGREEMENT_UPDATED' }).lean())!;
    expect(JSON.stringify(audit.details)).not.toContain('Новий платник');

    const bills = await request(app).get(appUrl('/bills')).set(owner.auth);
    expect(bills.body[0].payer).toBe('ТОВ «Новий платник»');
    expect(regular.kind).toBe('REGULAR');
  });

  it('belongs to the department; deletion is for an admin, and goes with the contract', async () => {
    expect((await create({}, elsewhere)).status).toBe(404);
    const { id } = (await create()).body;
    expect(
      (
        await request(app)
          .delete(url(`/${id}`))
          .query({ version: 1 })
          .set(owner.auth)
      ).status,
    ).toBe(403);

    await request(app)
      .delete(appUrl(`/contracts/${contractId}`))
      .query({ version: 1 })
      .set(admin.auth);
    expect(await Agreement.countDocuments()).toBe(0);
  });
});
