import { existsSync } from 'node:fs';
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
import { ensureInitialSupplier } from '../supplier/supplier.service';
import { Engineer } from '../engineers/engineer.model';
import { recomputeProcessing } from '../processing/processing.summary';
import { scanPath } from '../scans/scan.storage';
import { Signer } from '../signers/signer.model';
import { TechnicalConditions } from '../technicalConditions/technicalConditions.model';
import { Contract } from './contract.model';

const app = createApp();
const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);
// A .docx is a ZIP archive; its signature is what the server checks.
const docx = (text: string) =>
  Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), Buffer.from(text)]);
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

describe('contracts', () => {
  useTestDb();

  let owner: ApiSession;
  let elsewhere: ApiSession;
  let admin: ApiSession;
  let applicationId: string;
  let engineerId: string;

  const addTu = (connectionType = 'NON_STANDARD', id = applicationId) =>
    request(app).post(`${APPLICATIONS}/${id}/technical-conditions`).set(owner.auth).send({
      tuNumber: '32',
      objectName: 'Житловий будинок',
      functionalPurpose: 'Опалення, гаряче водопостачання, приготування їжі',
      capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
      objectConnectionPoint: 'Вузол обліку на фасаді будинку',
      meteringPoint: 'Лічильник на фасаді будинку',
      preparedDate: '2026-11-16',
      engineer: engineerId,
      gasFlow: '2,5',
      connectionType,
      gasPressure: 'LOW',
      connectionPoint: 'UNDERGROUND',
      customer: 'Франко Іван Якович',
      address: 'м. Одеса, вул. Лесі Українки, 34',
    });

  beforeEach(async () => {
    // Registered on 02.11.2026 (ODESA, code 8), TU of 16.11, today 20.11.
    const now = vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-11-02T09:00:00Z'));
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

  const url = (path = '', id = applicationId) => `${APPLICATIONS}/${id}/contracts${path}`;
  const draft = (who = owner, query: Record<string, string> = {}) =>
    request(app).get(url('/draft')).query(query).set(who.auth);
  // A non-standard connection's contract has fields of its own (2026-12-16).
  const terms = {
    customerPerson: 'Франка Івана Яковича',
    customerBasis: 'права власності',
    capacityLocation: 'діючому сталевому розподільчому газопроводі низького тиску',
    connectionLocation: 'діючому газопроводі-вводі (підйом із землі)',
    meteringLocation: 'встановити на межі балансової належності',
    projectDeveloper: 'CUSTOMER',
    meterInstaller: 'GRM_OPERATOR',
  };
  const contract = {
    contractNumber: '1',
    contractDate: '2026-11-16',
    department: 'ODESA',
    customer: 'Франко Іван Якович',
    address: 'м. Одеса, вул. Лесі Українки, 34',
    ...terms,
  };
  const create = (body: Record<string, unknown> = {}, who = owner, id = applicationId) =>
    request(app)
      .post(url('', id))
      .set(who.auth)
      .send({ ...contract, ...body });

  it('starts from the valid TU and the next number of the department', async () => {
    expect((await draft()).body.error.code).toBe('NO_TECHNICAL_CONDITIONS');
    await addTu();

    const res = await draft();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      connectionType: 'NON_STANDARD',
      contractNumber: '1',
      contractDate: '2026-11-16',
      department: 'ODESA',
      customer: 'Франко Іван Якович',
      address: 'м. Одеса, вул. Лесі Українки, 34',
      // Who does what: the TU's; these TU have none, so the application's.
      projectDeveloper: 'CUSTOMER',
      meterInstaller: 'GRM_OPERATOR',
    });
  });

  it('adds a contract, journalled in the history and in the audit without customer data', async () => {
    await addTu();

    const res = await create({ representative: 'Франко Тарас', comment: 'Довіреність № 5' });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      connectionType: 'NON_STANDARD',
      contractNumber: '1',
      contractDate: '2026-11-16',
      signedDate: null,
      representative: 'Франко Тарас',
      document: null,
      scan: null,
      cancellation: null,
      createdBy: { fullName: owner.user.fullName },
      version: 1,
    });
    expect((await Contract.findOne().lean())!.sequence).toBe(1);
    expect((await request(app).get(url()).set(owner.auth)).body).toHaveLength(1);
    const entry = await AuditLog.findOne({ action: 'CONTRACT_CREATED' }).lean();
    expect(entry).toMatchObject({
      entityType: 'Contract',
      details: { regNumber: '1т/26-8', contractNumber: '1', contractDate: '2026-11-16' },
    });
    expect(JSON.stringify(entry!.details)).not.toContain('Франко');
    expect(await ApplicationChange.findOne({ 'document.kind': 'CONTRACT' }).lean()).toMatchObject({
      action: 'CREATED',
      document: { number: '1' },
    });
  });

  describe('handed to the customer to read (2026-12-27)', () => {
    const processing = async () =>
      (await request(app).get(`${APPLICATIONS}/${applicationId}/processing`).set(owner.auth))
        .body as { status: string; handover: Record<string, unknown> | null };
    const mark = (id: string, version: number, handover: unknown, who = owner) =>
      request(app)
        .put(url(`/${id}/handover`))
        .set(who.auth)
        .send({ version, handover });
    const inPerson = { date: '2026-11-19', email: null };

    it('waits for the invoice for the TU and the contract; the registrar marks it', async () => {
      await ensureInitialSupplier();
      const tuId = (await addTu()).body.id as string;
      const { id } = (await create()).body as { id: string };
      const payment = `${APPLICATIONS}/${applicationId}/technical-conditions/${tuId}/payment`;
      const pay = (body: Record<string, unknown>) =>
        request(app)
          .put(payment)
          .set(owner.auth)
          .send({ invoiceDate: '2026-11-18', amount: '1 200', ...body });
      const issue = () => request(app).post(`${payment}/issue`).set(owner.auth);

      // Made up is not concluded; an invoice entered but not formed is not ready.
      const paid = await pay({ invoiceNumber: '' });
      expect(paid.status, JSON.stringify(paid.body)).toBe(200);
      expect(await processing()).toMatchObject({ status: 'TU_PREPARED', handover: null });
      expect((await mark(id, 1, inPerson)).body.error.code).toBe('NOTHING_TO_HAND_OVER');

      const formed = (await issue()).body.payment;
      expect((await processing()).handover).toEqual({
        contractId: id,
        contractVersion: 1,
        withInvoice: true,
        earliest: '2026-11-18',
        date: null,
        email: null,
      });

      const engineer = await signedInWithAuth(app, { login: 'engineer', role: 'ENGINEER' });
      // Theirs: the application is assigned to them, so it is refused, not hidden.
      await Engineer.updateOne({ _id: engineerId }, { $set: { userId: engineer.user._id } });
      const { version } = (
        await request(app).get(`${APPLICATIONS}/${applicationId}`).set(owner.auth)
      ).body as { version: number };
      await request(app)
        .put(`${APPLICATIONS}/${applicationId}/assignment`)
        .set(admin.auth)
        .send({ engineerId, version })
        .expect(200);
      expect((await mark(id, 1, inPerson, engineer)).status).toBe(403);
      expect((await mark(id, 1, inPerson, elsewhere)).status).toBe(404);
      const early = await mark(id, 1, { date: '2026-11-17', email: null });
      expect(early.body.error.details.fieldErrors.date).toBeDefined();
      const strange = await mark(id, 1, { date: '2026-11-19', email: 'other@example.com' });
      expect(strange.body.error.details.fieldErrors.email).toBeDefined();

      expect((await mark(id, 1, inPerson)).status).toBe(200);
      expect((await processing()).handover).toMatchObject({ date: '2026-11-19', email: null });
      expect((await mark(id, 1, null)).body.error.code).toBe('VERSION_CONFLICT');
      const entry = await ApplicationChange.findOne({
        'changes.field': 'handoverDate',
      }).lean();
      expect(entry?.changes).toEqual([
        expect.objectContaining({ field: 'handoverDate', oldValue: null, newValue: '2026-11-19' }),
      ]);

      // The invoice remade: the customer has the old one, so the mark no longer counts.
      vi.mocked(clock.now).mockReturnValue(new Date('2026-11-20T10:00:00Z'));
      await pay({ amount: '1 500', invoiceNumber: formed.invoiceNumber, version: formed.version });
      expect((await processing()).handover).toMatchObject({ date: '2026-11-19' });
      await issue();
      expect((await processing()).handover).toMatchObject({ date: null });

      // Marked again, taken away.
      expect((await mark(id, 2, { ...inPerson, date: '2026-11-20' })).status).toBe(200);
      expect((await mark(id, 3, null)).status).toBe(200);
      expect((await processing()).handover).toMatchObject({ date: null });

      // Concluded once its signing date is entered.
      const signed = await request(app)
        .patch(url(`/${id}`))
        .set(owner.auth)
        .send({ ...contract, signedDate: '2026-11-20', version: 4 });
      expect(signed.status).toBe(200);
      expect(await processing()).toMatchObject({ status: 'CONTRACT_SIGNED', handover: null });
      expect((await mark(id, 5, inPerson)).status).toBe(409);
    });

    it('needs the contract alone for a standard connection; annulled, the mark goes', async () => {
      await addTu('STANDARD');
      const { id } = (await create()).body as { id: string };
      expect((await processing()).handover).toMatchObject({ withInvoice: false, date: null });
      await mark(id, 1, inPerson);
      expect((await processing()).handover).toMatchObject({ date: '2026-11-19' });
      await request(app)
        .post(url(`/${id}/cancel`))
        .set(owner.auth)
        .send({ version: 2, reason: 'Помилка' });
      expect((await processing()).handover).toBeNull();
    });

    it('counts a contract from before the rule as concluded without a date', async () => {
      await addTu('STANDARD');
      const { id } = (await create()).body as { id: string };
      await Contract.collection.updateOne(
        { _id: (await Contract.findById(id))!._id },
        { $set: { createdAt: new Date('2026-12-26T21:59:00Z') } },
      );
      await recomputeProcessing((await Contract.findById(id))!.applicationId);
      expect(await processing()).toMatchObject({ status: 'CONTRACT_SIGNED', handover: null });
    });
  });

  it('numbers after the largest number of the department, with «Р» for a reconstruction', async () => {
    await addTu('RECONSTRUCTION');
    await create({ contractNumber: '41' });
    await request(app)
      .post(url(`/${(await Contract.findOne().lean())!._id}/cancel`))
      .set(owner.auth)
      .send({ reason: 'Помилка в даних', version: 1 });

    // The cancelled contract keeps its number: the next one follows it.
    expect((await draft()).body).toMatchObject({ contractNumber: '42-Р' });
    // Another department has its own sequence.
    expect((await draft(admin, { department: 'RENI' })).body.contractNumber).toBe('1-Р');
  });

  it('leaves the number and the date to the user while a valid contract exists', async () => {
    await addTu();
    await create();

    expect((await draft()).body).toMatchObject({ contractNumber: null, contractDate: null });
    // A number of the sequence is taken once per department, «Р» or not.
    const taken = await create({ contractNumber: '1-Р' });
    expect(taken.status).toBe(409);
    expect(taken.body.error.details.fieldErrors.contractNumber).toEqual([
      'Договір № 1-Р уже є в цьому управлінні',
    ]);
    // A number written another way is not in the sequence.
    expect((await create({ contractNumber: 'Д-7/2026' })).status).toBe(201);
  });

  it('checks the dates', async () => {
    await addTu();
    expect((await create({ contractDate: '2026-11-01' })).body.error.details.fieldErrors).toEqual({
      contractDate: ['Дата договору не може бути раніше дати реєстрації заяви (02.11.2026)'],
    });
    expect((await create({ signedDate: '2026-11-21' })).body.error.details.fieldErrors).toEqual({
      signedDate: ['Дата укладання договору не може бути в майбутньому'],
    });
  });

  it('changes a contract the user saw, with the changes in the history', async () => {
    await addTu();
    const { id } = (await create()).body;

    const res = await request(app)
      .patch(url(`/${id}`))
      .set(owner.auth)
      .send({ ...contract, version: 1, signedDate: '2026-11-19', representative: 'Франко Тарас' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ signedDate: '2026-11-19', version: 2 });
    const stale = await request(app)
      .patch(url(`/${id}`))
      .set(owner.auth)
      .send({ ...contract, version: 1 });
    expect(stale.status).toBe(409);
    const change = await ApplicationChange.findOne({ action: 'UPDATED' }).lean();
    expect(change!.changes.map((c) => c.field)).toEqual(['signedDate', 'representative']);
    const entry = await AuditLog.findOne({ action: 'CONTRACT_UPDATED' }).lean();
    expect(entry!.details).toMatchObject({
      changes: [{ field: 'signedDate', from: null, to: '2026-11-19' }, { field: 'representative' }],
    });
  });

  describe('a non-standard connection’s contract (2026-12-16)', () => {
    const ladyha = {
      person: 'технічного директора Ладиги Максима Валентиновича',
      basis: 'довіреності № 188 від «25» грудня 2025 року',
      position: 'Технічний директор',
      name: 'М.В. Ладига',
      city: 'м. Одеса',
    };
    const addSigner = (department: string, fields: Partial<typeof ladyha>) =>
      Signer.create({
        department,
        ...fields,
        documents: ['AGREEMENT'],
        defaultFor: ['AGREEMENT'],
      });

    it('takes who does what from the TU', async () => {
      await addTu('NON_STANDARD_CAPACITY');
      await TechnicalConditions.updateOne(
        {},
        { projectDeveloper: 'GRM_OPERATOR', meterInstaller: 'CUSTOMER' },
      );

      expect((await draft()).body).toMatchObject({
        connectionType: 'NON_STANDARD_CAPACITY',
        projectDeveloper: 'GRM_OPERATOR',
        meterInstaller: 'CUSTOMER',
      });
    });

    it('requires its own fields', async () => {
      await addTu();

      const res = await create({
        customerPerson: '',
        capacityLocation: ' ',
        projectDeveloper: null,
      });

      expect(res.status).toBe(400);
      expect(res.body.error.details.fieldErrors).toEqual({
        customerPerson: ['Вкажіть, в особі кого діє замовник'],
        capacityLocation: ['Вкажіть місце забезпечення потужності'],
        projectDeveloper: ['Оберіть розробника проєкту'],
      });
      expect((await create({ meterInstaller: 'NOBODY' })).status).toBe(400);
      expect(
        (await create({ meteringLocation: 'а'.repeat(1001) })).body.error.details.fieldErrors,
      ).toEqual({ meteringLocation: ['прогнозована точка вимірювання: не більше 1000 символів'] });
      expect(await Contract.countDocuments()).toBe(0);
    });

    it('keeps its fields and a copy of the department’s signer', async () => {
      await addTu();
      await addSigner('ODESA', ladyha);
      await addSigner('RENI', { person: 'директора Іншого І.І.', name: 'І.І. Інший' });

      const res = await create({ connectionLocation: 'вводі,\nпідйом із землі' });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        ...terms,
        connectionLocation: 'вводі, підйом із землі',
        technicalConditionsId: String((await TechnicalConditions.findOne().lean())!._id),
        signer: ladyha,
      });

      // A change of the register does not rewrite the saved contract.
      await Signer.updateOne({ department: 'ODESA' }, { name: 'Х.Х. Новий' });
      const edited = await request(app)
        .patch(url(`/${res.body.id}`))
        .set(owner.auth)
        .send({
          ...contract,
          version: 1,
          connectionLocation: 'вводі, підйом із землі',
          customerBasis: 'довіреності № 5',
        });
      expect(edited.body).toMatchObject({ customerBasis: 'довіреності № 5', signer: ladyha });
      const change = await ApplicationChange.findOne({ action: 'UPDATED' }).lean();
      expect(change!.changes).toEqual([
        expect.objectContaining({
          field: 'customerBasis',
          oldValue: 'права власності',
          newValue: 'довіреності № 5',
        }),
      ]);
      // The customer's data stay out of the audit.
      const entry = await AuditLog.findOne({ action: 'CONTRACT_UPDATED' }).lean();
      expect(entry!.details).toMatchObject({ changes: [{ field: 'customerBasis' }] });

      // Another department: its own signer.
      const moved = await request(app)
        .patch(url(`/${res.body.id}`))
        .set(admin.auth)
        .send({ ...contract, version: 2, department: 'RENI' });
      expect(moved.body.signer).toMatchObject({ name: 'І.І. Інший' });
    });

    it('is not asked of the other types, which keep none of it', async () => {
      await addTu('RECONSTRUCTION');
      await addSigner('ODESA', ladyha);

      const res = await create({ contractNumber: '1-Р', customerPerson: null });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        customerPerson: null,
        capacityLocation: null,
        projectDeveloper: null,
        signer: null,
      });
      expect((await draft()).body).toMatchObject({ projectDeveloper: null, meterInstaller: null });
    });
  });

  it('is found in the registry by its number until cancelled (2026-11-22)', async () => {
    await addTu();
    const found = async (q: string) =>
      (await request(app).get(APPLICATIONS).query({ q }).set(owner.auth)).body.data.map(
        (row: { id: string }) => row.id,
      );
    const { id } = (await create({ contractNumber: '777' })).body;
    expect(await found('777')).toEqual([applicationId]);
    // And in its column of the registry.
    const listed = await request(app).get(APPLICATIONS).set(owner.auth);
    expect(listed.body.data[0].contractNumber).toBe('777');

    await request(app)
      .patch(url(`/${id}`))
      .set(owner.auth)
      .send({ ...contract, contractNumber: '778', version: 1 });
    expect(await found('777')).toEqual([]);
    expect(await found('778')).toEqual([applicationId]);

    await request(app)
      .post(url(`/${id}/cancel`))
      .set(owner.auth)
      .send({ reason: 'Помилка в номері', version: 2 });
    expect(await found('778')).toEqual([]);
    expect((await request(app).get(APPLICATIONS).set(owner.auth)).body.data[0].contractNumber).toBe(
      null,
    );
  });

  it('is found by its customer and address, and so is the TU, as they name them (2026-11-27)', async () => {
    await addTu();
    const found = async (q: string) =>
      (await request(app).get(APPLICATIONS).query({ q }).set(owner.auth)).body.data.map(
        (row: { id: string }) => row.id,
      );
    // The TU's customer and address, as written in it.
    expect(await found('Франко Іван')).toEqual([applicationId]);
    expect(await found('Лесі Українки')).toEqual([applicationId]);

    const { id } = (
      await create({ customer: 'Шевчук Марія Петрівна', address: 'м. Одеса, вул. Садова, 9' })
    ).body;
    expect(await found('Шевчук')).toEqual([applicationId]);
    expect(await found('Садова')).toEqual([applicationId]);

    await request(app)
      .patch(url(`/${id}`))
      .set(owner.auth)
      .send({
        ...contract,
        customer: 'Коваль Ганна',
        address: 'м. Одеса, вул. Липова, 2',
        version: 1,
      });
    expect(await found('Шевчук')).toEqual([]);
    expect(await found('Садова')).toEqual([]);
    expect(await found('Коваль Ганна')).toEqual([applicationId]);
    expect(await found('Липова')).toEqual([applicationId]);

    await request(app)
      .post(url(`/${id}/cancel`))
      .set(owner.auth)
      .send({ reason: 'Помилка', version: 2 });
    expect(await found('Липова')).toEqual([]);
  });

  it('keeps the Word document and the signed scan, checking what they are', async () => {
    await addTu();
    const { id } = (await create()).body;
    const upload = (kind: 'document' | 'scan', file: Buffer, name: string, type: string) =>
      request(app)
        .put(url(`/${id}/files/${kind}`))
        .set(owner.auth)
        .attach(kind === 'document' ? 'document' : 'scan', file, {
          filename: name,
          contentType: type,
        });

    const word = await upload('document', docx('договір'), 'Договір 1-8.docx', DOCX_TYPE);
    expect(word.status).toBe(200);
    expect(word.body.document).toMatchObject({ name: 'Договір 1-8.docx' });
    const signed = await upload('scan', pdf('підписаний'), 'Договір.pdf', 'application/pdf');
    expect(signed.body.scan).toMatchObject({ name: 'Договір.pdf' });
    expect((await upload('document', pdf('ні'), 'Договір.docx', DOCX_TYPE)).body.error.code).toBe(
      'NOT_DOCX',
    );
    expect((await upload('document', docx('ні'), 'a.pdf', 'application/pdf')).status).toBe(400);

    const download = await request(app)
      .get(url(`/${id}/files/document`))
      .set(elsewhere.auth);
    expect(download.status).toBe(404);
    const file = await request(app)
      .get(url(`/${id}/files/document`))
      .set(owner.auth);
    expect(file.headers['content-type']).toBe(DOCX_TYPE);
    expect(file.headers['content-disposition']).toMatch(/^attachment;/);

    const stored = (await Contract.findById(id).lean())!;
    const removed = await request(app)
      .delete(url(`/${id}/files/document`))
      .set(owner.auth);
    expect(removed.body.document).toBeNull();
    expect(existsSync(scanPath(stored.document!.fileId, 'docx'))).toBe(false);
    expect(existsSync(scanPath(stored.scan!.fileId))).toBe(true);
  });

  it('is cancelled by the department, deleted for good only by an admin', async () => {
    await addTu();
    const { id } = (await create()).body;
    await request(app)
      .put(url(`/${id}/files/scan`))
      .set(owner.auth)
      .attach('scan', pdf('скан'), { filename: 'скан.pdf', contentType: 'application/pdf' });

    expect(
      (
        await request(app)
          .post(url(`/${id}/cancel`))
          .set(elsewhere.auth)
          .send({ reason: 'Не те', version: 1 })
      ).status,
    ).toBe(404);
    const cancelled = await request(app)
      .post(url(`/${id}/cancel`))
      .set(owner.auth)
      .send({ reason: 'Помилка в даних', version: 1 });
    expect(cancelled.body.cancellation).toMatchObject({ reason: 'Помилка в даних' });
    const edit = await request(app)
      .patch(url(`/${id}`))
      .set(owner.auth)
      .send({ ...contract, version: 2 });
    expect(edit.body.error.code).toBe('DOCUMENT_CANCELLED');

    const file = (await Contract.findById(id).lean())!.scan!.fileId;
    expect(
      (
        await request(app)
          .delete(url(`/${id}`))
          .query({ version: 2 })
          .set(owner.auth)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .delete(url(`/${id}`))
          .query({ version: 2 })
          .set(admin.auth)
      ).status,
    ).toBe(204);
    expect(await Contract.countDocuments()).toBe(0);
    expect(existsSync(scanPath(file))).toBe(false);
    expect(await AuditLog.exists({ action: 'CONTRACT_DELETED' })).toBeTruthy();
  });

  it('goes with its application', async () => {
    await addTu();
    const { id } = (await create()).body;
    await request(app)
      .put(url(`/${id}/files/document`))
      .set(owner.auth)
      .attach('document', docx('договір'), { filename: 'д.docx', contentType: DOCX_TYPE });
    const file = (await Contract.findById(id).lean())!.document!.fileId;

    const res = await request(app)
      .delete(`${APPLICATIONS}/${applicationId}`)
      .query({ version: 1 })
      .set(admin.auth);

    expect(res.status).toBe(204);
    expect(await Contract.countDocuments()).toBe(0);
    expect(existsSync(scanPath(file, 'docx'))).toBe(false);
  });
});
