import { existsSync } from 'node:fs';
import { Types } from 'mongoose';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app';
import {
  APPLICATIONS,
  type ApiSession,
  registerApplication,
  signedInWithAuth,
  NON_STANDARD_CONTRACT_TERMS,
} from '../../test/applications';
import { useTestDb } from '../../test/db';
import { clock } from '../../utils/clock';
import { ApplicationChange } from '../applications/applicationChange.model';
import { AuditLog } from '../audit/auditLog.model';
import { Signer } from '../signers/signer.model';
import { Engineer } from '../engineers/engineer.model';
import { scanPath } from '../scans/scan.storage';
import { Subcontractor } from '../subcontractors/subcontractor.model';
import { Agreement } from '../agreements/agreement.model';
import { Invoice } from '../invoices/invoice.model';
import { Subcontract } from './subcontract.model';

const app = createApp();
const SIGNER = {
  person: 'технічного директора Ладиги М.В.',
  basis: 'довіреності №188 від «25» грудня 2025 року',
  position: 'Технічний директор\nАТ «Одесагаз»',
  name: 'М.В. Ладига',
  city: 'м. Одеса',
};
const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);

describe('subcontracts (2026-12-01)', () => {
  useTestDb();

  let owner: ApiSession;
  let elsewhere: ApiSession;
  let admin: ApiSession;
  let applicationId: string;
  let signerId: string;
  let subcontractorId: string;
  let otherSubcontractorId: string;

  const base = (id = applicationId) => `${APPLICATIONS}/${id}`;
  const url = (path = '', id = applicationId) => `${base(id)}/subcontracts${path}`;

  async function addTuAndContract(id = applicationId, connectionType = 'STANDARD') {
    const engineer = await Engineer.findOne({ department: 'ODESA' });
    await request(app)
      .post(`${base(id)}/technical-conditions`)
      .set(owner.auth)
      .send({
        tuNumber: '32',
        objectName: 'Житловий будинок',
        functionalPurpose: 'Опалення, гаряче водопостачання, приготування їжі',
        capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
        objectConnectionPoint: 'Вузол обліку на фасаді будинку',
        meteringPoint: 'Лічильник на фасаді будинку',
        preparedDate: '2026-11-16',
        engineer: String(engineer!._id),
        gasFlow: '2,5',
        connectionType,
        gasPressure: 'LOW',
        connectionPoint: 'UNDERGROUND',
        customer: 'Франко Іван Якович',
        address: 'м. Одеса, вул. Лесі Українки, 34',
      })
      .expect(201);
    await request(app)
      .post(`${base(id)}/contracts`)
      .set(owner.auth)
      .send({
        contractNumber: '1',
        contractDate: '2026-11-16',
        department: 'ODESA',
        customer: 'Франко Іван Якович',
        address: 'м. Одеса, вул. Лесі Українки, 34',
        ...NON_STANDARD_CONTRACT_TERMS,
      })
      .expect(201);
  }

  const subcontract = (fields: Record<string, unknown> = {}) => ({
    contractNumber: '1',
    contractDate: '2026-11-18',
    amount: '30 673,42',
    workDays: 60,
    subcontractorId,
    ...fields,
  });

  beforeEach(async () => {
    // Registered on 02.11.2026 (ODESA), TU and contract of 16.11, today 20.11.
    const now = vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-11-02T09:00:00Z'));
    owner = await signedInWithAuth(app, { login: 'owner' });
    elsewhere = await signedInWithAuth(app, { login: 'elsewhere', department: 'RENI' });
    admin = await signedInWithAuth(app, { login: 'boss', role: 'ADMIN' });
    applicationId = (await registerApplication(app, owner)).id;
    await Engineer.create({
      fullName: 'Бойко Андрій',
      department: 'ODESA',
      createdBy: admin.user._id,
    });
    const details = {
      vatPayer: false,
      director: 'Хаджиоглов І.Л.',
      directorGenitive: 'Хаджиоглова І.Л.',
      iban: 'UA000000000000000000000000000',
      createdBy: admin.user._id,
    };
    subcontractorId = String(
      (await Subcontractor.create({ name: 'ТОВ «Спецмонтаж»', ...details }))._id,
    );
    otherSubcontractorId = String(
      (await Subcontractor.create({ name: 'ТОВ «Газбуд»', ...details, vatPayer: true }))._id,
    );
    signerId = String(
      (
        await Signer.create({
          ...SIGNER,
          department: 'ODESA',
          documents: ['SUBCONTRACT'],
          defaultFor: ['SUBCONTRACT'],
        })
      )._id,
    );
    now.mockReturnValue(new Date('2026-11-20T09:00:00Z'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('needs the valid TU and a contract with the customer', async () => {
    const noTu = await request(app).post(url()).set(owner.auth).send(subcontract());
    expect(noTu.status).toBe(409);
    expect(noTu.body.error.code).toBe('NO_TECHNICAL_CONDITIONS');

    const engineer = await Engineer.findOne({ department: 'ODESA' });
    await request(app)
      .post(`${base()}/technical-conditions`)
      .set(owner.auth)
      .send({
        tuNumber: '32',
        objectName: 'Житловий будинок',
        functionalPurpose: 'Опалення, гаряче водопостачання, приготування їжі',
        capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
        objectConnectionPoint: 'Вузол обліку на фасаді будинку',
        meteringPoint: 'Лічильник на фасаді будинку',
        preparedDate: '2026-11-16',
        engineer: String(engineer!._id),
        gasFlow: '2,5',
        connectionType: 'STANDARD',
        gasPressure: 'LOW',
        connectionPoint: 'UNDERGROUND',
        customer: 'Франко Іван Якович',
        address: 'м. Одеса, вул. Лесі Українки, 34',
      })
      .expect(201);
    const noContract = await request(app).post(url()).set(owner.auth).send(subcontract());
    expect(noContract.status).toBe(409);
    expect(noContract.body.error.code).toBe('NO_CONTRACT');
  });

  it('numbers from 1, after a typed number takes the next; dated today', async () => {
    await addTuAndContract();
    const first = await request(app).get(url('/draft')).set(owner.auth);
    expect(first.body).toEqual({ contractNumber: '1', contractDate: '2026-11-20' });

    const created = await request(app)
      .post(url())
      .set(owner.auth)
      .send(subcontract({ contractNumber: '3526' }));
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      connectionType: 'STANDARD',
      contractNumber: '3526',
      contractDate: '2026-11-18',
      amount: 30673.42,
      workDays: 60,
      dueDate: '2027-01-17',
      subcontractorId,
      subcontractor: { name: 'ТОВ «Спецмонтаж»', vatPayer: false, iban: expect.any(String) },
      scan: null,
      estimate: null,
      estimateScan: null,
      cancellation: null,
      version: 1,
    });
    expect(await Subcontract.findOne().lean()).toMatchObject({ amountKopecks: 3067342 });

    const next = await request(app).get(url('/draft')).set(owner.auth);
    expect(next.body.contractNumber).toBe('3527');
  });

  it('copies the register’s signer: the default one, or the one chosen', async () => {
    await addTuAndContract();
    const created = await request(app).post(url()).set(owner.auth).send(subcontract());
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ signerId, signer: SIGNER });

    // A later change in the register leaves the subcontract's copy.
    await Signer.updateOne({ _id: signerId }, { basis: 'довіреності №1 від «2» січня 2027 року' });
    const list = await request(app).get(url()).set(owner.auth);
    expect(list.body[0].signer.basis).toBe(SIGNER.basis);

    // Another one chosen: a copy of theirs, in the history by its fields.
    const other = await Signer.create({
      ...SIGNER,
      name: 'О.О. Іваненко',
      department: 'ODESA',
      documents: ['SUBCONTRACT'],
    });
    const changed = await request(app)
      .patch(url(`/${created.body.id}`))
      .set(owner.auth)
      .send(subcontract({ signerId: String(other._id), version: created.body.version }));
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({
      signerId: String(other._id),
      signer: { name: 'О.О. Іваненко', basis: SIGNER.basis },
    });

    // Another department's signer, or one not signing subcontracts, is not chosen.
    const reni = await Signer.create({
      ...SIGNER,
      department: 'RENI',
      documents: ['SUBCONTRACT'],
    });
    const foreign = await request(app)
      .patch(url(`/${created.body.id}`))
      .set(owner.auth)
      .send(subcontract({ signerId: String(reni._id), version: changed.body.version }));
    expect(foreign.status).toBe(400);
    expect(foreign.body.error.details.fieldErrors.signerId).toBeDefined();
  });

  it('is not made without the department’s signer', async () => {
    await addTuAndContract();
    await Signer.deleteMany({});
    const refused = await request(app).post(url()).set(owner.auth).send(subcontract());
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('NO_SIGNER');
  });

  it('one valid per application; a number once per department', async () => {
    await addTuAndContract();
    // A standard connection has no additional agreements (2026-12-13).
    const agreement = await request(app)
      .post(url())
      .set(owner.auth)
      .send(subcontract({ invoiceId: 'a'.repeat(24) }));
    expect(agreement.body.error.details.fieldErrors.invoiceId).toEqual([
      'У стандартному приєднанні додаткових угод немає',
    ]);
    const created = await request(app).post(url()).set(owner.auth).send(subcontract());
    const again = await request(app)
      .post(url())
      .set(owner.auth)
      .send(subcontract({ contractNumber: '2' }));
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('DOCUMENT_TAKEN');

    await request(app)
      .post(url(`/${created.body.id}/cancel`))
      .set(owner.auth)
      .send({ reason: 'Помилка', version: 1 })
      .expect(200);
    // The cancelled one keeps its number.
    const sameNumber = await request(app).post(url()).set(owner.auth).send(subcontract());
    expect(sameNumber.status).toBe(409);
    expect(sameNumber.body.error.details.fieldErrors.contractNumber).toEqual([
      'Договір субпідряду № 1 уже є в цьому управлінні',
    ]);
    const second = await request(app)
      .post(url())
      .set(owner.auth)
      .send(subcontract({ contractNumber: '2' }));
    expect(second.status).toBe(201);

    // Restoring would make two valid.
    const restore = await request(app)
      .post(url(`/${created.body.id}/restore`))
      .set(admin.auth)
      .send({ version: 2 });
    expect(restore.status).toBe(409);
    expect(restore.body.error.code).toBe('DOCUMENT_TAKEN');
  });

  it('is made to an additional agreement, one valid per calculation (2026-12-13)', async () => {
    await addTuAndContract(applicationId, 'NON_STANDARD');
    const appId = new Types.ObjectId(applicationId);
    // Calculations with their agreements, as their modules leave them: only what is checked.
    const calculation = async (agreementNumber: number, cancelled = false) =>
      (
        await Invoice.collection.insertOne({
          applicationId: appId,
          agreementNumber,
          ...(cancelled && {
            cancellation: { reason: 'Помилка', at: new Date(), by: owner.user._id },
          }),
        })
      ).insertedId;
    const agreement = (invoiceId: Types.ObjectId, agreementNumber: number) =>
      Agreement.collection.insertOne({
        applicationId: appId,
        invoiceId,
        agreementNumber,
        active: true,
      });
    const first = await calculation(1);
    const second = await calculation(2);
    const cancelled = await calculation(3, true);
    await agreement(first, 1);
    await agreement(cancelled, 3);
    const add = (fields: Record<string, unknown>) =>
      request(app).post(url()).set(owner.auth).send(subcontract(fields));
    const fieldErrors = async (fields: Record<string, unknown>) =>
      (await add(fields)).body.error.details.fieldErrors;

    expect(await fieldErrors({})).toEqual({ invoiceId: ['Оберіть додаткову угоду'] });
    // No agreement yet, or a cancelled calculation: nothing to make it to.
    const missing = { invoiceId: ['Додаткову угоду не знайдено або її скасовано'] };
    expect(await fieldErrors({ invoiceId: String(second) })).toEqual(missing);
    expect(await fieldErrors({ invoiceId: String(cancelled) })).toEqual(missing);

    const made = await add({ invoiceId: String(first) });
    expect(made.status).toBe(201);
    expect(made.body.invoiceId).toBe(String(first));
    const audit = await AuditLog.findOne({ action: 'SUBCONTRACT_CREATED' }).lean();
    expect(audit!.details).toMatchObject({ agreement: 'дод. угода № 1' });
    const taken = await add({ invoiceId: String(first), contractNumber: '2' });
    expect(taken.status).toBe(409);
    expect(taken.body.error.message).toMatch(/^До цієї додаткової угоди вже є чинний/);

    // The next queue's agreement takes its own subcontract.
    await agreement(second, 2);
    const next = await add({ invoiceId: String(second), contractNumber: '2' });
    expect(next.status).toBe(201);

    // Moved to a taken agreement: refused; to a free one: journaled by its number.
    const change = (invoiceId: Types.ObjectId, version: number) =>
      request(app)
        .patch(url(`/${made.body.id}`))
        .set(owner.auth)
        .send({ ...subcontract({ invoiceId: String(invoiceId) }), version });
    expect((await change(second, 1)).body.error.code).toBe('DOCUMENT_TAKEN');
    await request(app)
      .post(url(`/${next.body.id}/cancel`))
      .set(owner.auth)
      .send({ reason: 'Інший субпідрядник', version: 1 });
    expect((await change(second, 1)).body).toMatchObject({
      invoiceId: String(second),
      version: 2,
    });
    expect(
      await ApplicationChange.exists({
        'changes.field': 'agreement',
        'changes.from': 'дод. угода № 1',
        'changes.to': 'дод. угода № 2',
      }),
    ).toBeTruthy();
  });

  it('refuses a deactivated subcontractor, a future date and a stranger', async () => {
    await addTuAndContract();
    await Subcontractor.updateOne({ _id: otherSubcontractorId }, { isActive: false });
    const inactive = await request(app)
      .post(url())
      .set(owner.auth)
      .send(subcontract({ subcontractorId: otherSubcontractorId }));
    expect(inactive.status).toBe(400);
    expect(inactive.body.error.details.fieldErrors.subcontractorId).toBeDefined();

    const future = await request(app)
      .post(url())
      .set(owner.auth)
      .send(subcontract({ contractDate: '2026-11-23' }));
    expect(future.status).toBe(400);

    const stranger = await request(app).get(url()).set(elsewhere.auth);
    expect(stranger.status).toBe(404);
  });

  it('changes, journals, keeps files and is deleted by an admin only', async () => {
    await addTuAndContract();
    const created = (await request(app).post(url()).set(owner.auth).send(subcontract())).body;

    const changed = await request(app)
      .patch(url(`/${created.id}`))
      .set(owner.auth)
      .send({
        ...subcontract({ workDays: 30, subcontractorId: otherSubcontractorId }),
        version: 1,
      });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({
      workDays: 30,
      dueDate: '2026-12-18',
      subcontractor: { name: 'ТОВ «Газбуд»', vatPayer: true },
      version: 2,
    });
    const stale = await request(app)
      .patch(url(`/${created.id}`))
      .set(owner.auth)
      .send({ ...subcontract(), version: 1 });
    expect(stale.status).toBe(409);

    const scan = await request(app)
      .put(url(`/${created.id}/files/scan`))
      .set(owner.auth)
      .attach('scan', pdf('скан'), { filename: 'Договір.pdf', contentType: 'application/pdf' });
    expect(scan.status).toBe(200);
    const estimate = await request(app)
      .put(url(`/${created.id}/files/estimate`))
      .set(owner.auth)
      .attach('imd', Buffer.from('imd'), {
        filename: 'Кошторис.imd',
        contentType: 'application/octet-stream',
      });
    expect(estimate.status).toBe(200);
    expect(estimate.body).toMatchObject({
      scan: { name: 'Договір.pdf' },
      estimate: { name: 'Кошторис.imd' },
      estimateScan: null,
      version: 2,
    });
    const wrong = await request(app)
      .put(url(`/${created.id}/files/estimateScan`))
      .set(owner.auth)
      .attach('scan', Buffer.from('not a pdf'), {
        filename: 'к.pdf',
        contentType: 'application/pdf',
      });
    expect(wrong.status).toBe(400);
    const download = await request(app)
      .get(url(`/${created.id}/files/estimate`))
      .set(owner.auth);
    expect(download.status).toBe(200);

    const history = await ApplicationChange.find({ 'document.kind': 'SUBCONTRACT' })
      .sort({ createdAt: 1, _id: 1 })
      .lean();
    expect(history.map((entry) => entry.action)).toEqual([
      'CREATED',
      'UPDATED',
      'UPDATED',
      'UPDATED',
    ]);
    expect(history[1]!.changes).toEqual([
      { field: 'workDays', oldValue: 60, newValue: 30 },
      { field: 'subcontractor', oldValue: 'ТОВ «Спецмонтаж»', newValue: 'ТОВ «Газбуд»' },
    ]);

    const processing = await request(app).get(`${base()}/processing`).set(owner.auth);
    expect(processing.body.events).toContainEqual(
      expect.objectContaining({
        type: 'SUBCONTRACT',
        date: '2026-11-18',
        number: '1',
        person: 'ТОВ «Газбуд»',
        scanName: 'Договір.pdf',
      }),
    );

    const stored = await Subcontract.findById(created.id).lean();
    const notAdmin = await request(app)
      .delete(url(`/${created.id}`))
      .query({ version: 2 })
      .set(owner.auth);
    expect(notAdmin.status).toBe(403);
    await request(app)
      .delete(url(`/${created.id}`))
      .query({ version: 2 })
      .set(admin.auth)
      .expect(204);
    expect(await Subcontract.countDocuments()).toBe(0);
    expect(existsSync(scanPath(stored!.scan!.fileId))).toBe(false);
    expect(existsSync(scanPath(stored!.estimate!.fileId, 'imd'))).toBe(false);
    const audit = await AuditLog.findOne({ action: 'SUBCONTRACT_DELETED' }).lean();
    expect(audit).toMatchObject({ entityType: 'Subcontract', details: { contractNumber: '1' } });
  });

  it('goes with its application', async () => {
    await addTuAndContract();
    const created = (await request(app).post(url()).set(owner.auth).send(subcontract())).body;
    await request(app)
      .put(url(`/${created.id}/files/scan`))
      .set(owner.auth)
      .attach('scan', pdf('скан'), { filename: 'Договір.pdf', contentType: 'application/pdf' })
      .expect(200);
    const stored = await Subcontract.findById(created.id).lean();
    const current = await request(app).get(base()).set(admin.auth);
    await request(app)
      .delete(base())
      .query({ version: current.body.version })
      .set(admin.auth)
      .expect(204);
    expect(await Subcontract.countDocuments()).toBe(0);
    expect(existsSync(scanPath(stored!.scan!.fileId))).toBe(false);
  });
});
