import { existsSync } from 'node:fs';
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
import { ApplicationChange } from '../applications/applicationChange.model';
import { AuditLog } from '../audit/auditLog.model';
import { Engineer } from '../engineers/engineer.model';
import { scanPath } from '../scans/scan.storage';
import { ApplicationResponse } from './response.model';

const app = createApp();

describe('responses to an application', () => {
  useTestDb();

  let now: MockInstance<() => Date>;
  let owner: ApiSession;
  let colleague: ApiSession;
  let head: ApiSession;
  let elsewhere: ApiSession;
  let admin: ApiSession;
  let applicationId: string;
  let engineerId: string;

  beforeEach(async () => {
    // Registered on Monday 02.11.2026; the responses come later.
    now = vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-11-02T09:00:00Z'));
    owner = await signedInWithAuth(app, { login: 'owner' });
    colleague = await signedInWithAuth(app, { login: 'colleague' });
    head = await signedInWithAuth(app, { login: 'head', role: 'VTV_HEAD' });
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

  const url = (path = '') => `${APPLICATIONS}/${applicationId}/responses${path}`;
  const add = (body: Record<string, unknown> = {}, who = head) =>
    request(app)
      .post(url())
      .set(who.auth)
      .send({
        outgoingNumber: '125',
        responseDate: '2026-11-06',
        engineer: engineerId,
        ...RESPONSE_REMARKS,
        ...body,
      });
  const list = (who = owner) => request(app).get(url()).set(who.auth);
  const patch = (id: string, body: Record<string, unknown>, who = owner) =>
    request(app)
      .patch(url(`/${id}`))
      .set(who.auth)
      .send(body);

  it('records a response with its working days since the registration', async () => {
    const res = await add();

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      applicationId,
      outgoingNumber: '125',
      responseDate: '2026-11-06',
      engineer: { id: engineerId, fullName: 'Бойко Андрій' },
      clarification: null,
      cancelledClarifications: [],
      emailSentAt: null,
      emailSentTo: null,
      handedOverAt: null,
      workingDays: 4, // 03–06.11; the registration day is not counted
      scan: null,
      previousScans: [],
      cancellation: null,
      createdBy: { id: head.user.id },
      version: 1,
    });
    expect(await AuditLog.findOne({ action: 'RESPONSE_CREATED' }).lean()).toMatchObject({
      entityType: 'ApplicationResponse',
      details: {
        applicationId,
        regNumber: '1т/26-8',
        outgoingNumber: '125',
        responseDate: '2026-11-06',
      },
    });
  });

  it('allows one valid response: another only once it is cancelled (2026-12-26)', async () => {
    const { body: first } = await add();
    const second = await add({ outgoingNumber: '126' }, admin);
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('DOCUMENT_TAKEN');

    const cancelled = await request(app)
      .post(url(`/${first.id}/cancel`))
      .set(owner.auth)
      .send({ version: 1, reason: 'Помилка' });
    expect(cancelled.status).toBe(200);
    expect((await add({ outgoingNumber: '126' })).status).toBe(201);
    // The cancelled one cannot come back beside it.
    const restored = await request(app)
      .post(url(`/${first.id}/restore`))
      .set(admin.auth)
      .send({ version: 2 });
    expect(restored.status).toBe(409);
    expect(restored.body.error.code).toBe('DOCUMENT_TAKEN');
    expect((await list()).body).toHaveLength(2);
  });

  it('keeps one of two responses sent at once', async () => {
    const results = await Promise.all([add(), add({ outgoingNumber: '126' })]);
    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    expect((await list()).body).toHaveLength(1);
  });

  describe('numbers (2026-12-26)', () => {
    const another = async (who = owner) => {
      now.mockReturnValue(new Date('2026-11-02T09:00:00Z'));
      const id = (await registerApplication(app, who)).id;
      now.mockReturnValue(new Date('2026-11-20T09:00:00Z'));
      return id;
    };
    const addTo = (id: string, body: Record<string, unknown> = {}) =>
      request(app)
        .post(`${APPLICATIONS}/${id}/responses`)
        .set(admin.auth)
        .send({ responseDate: '2026-11-06', engineer: engineerId, ...RESPONSE_REMARKS, ...body });
    const next = (id: string, date: string) =>
      request(app)
        .get(`${APPLICATIONS}/${id}/responses/next-number`)
        .query({ date })
        .set(admin.auth);

    it('gives the smallest free one of the year in the department; none twice', async () => {
      const [first, second, third] = [await another(), await another(), await another()];
      expect((await addTo(first)).body.outgoingNumber).toBe('1');
      // Typed instead: the ones between stay for the next.
      expect((await addTo(second, { outgoingNumber: '03' })).body.outgoingNumber).toBe('3');
      expect((await next(third, '2026-11-06')).body).toEqual({ outgoingNumber: '2' });
      const taken = await addTo(third, { outgoingNumber: '3' });
      expect(taken.status).toBe(400);
      expect(taken.body.error.details.fieldErrors.outgoingNumber).toEqual([
        'Відповідь № 3 за 2026 рік уже зареєстровано',
      ]);
      expect((await addTo(third, { outgoingNumber: '125/01-15' })).status).toBe(400);
      expect((await addTo(third)).body.outgoingNumber).toBe('2');
      // From 1 in another year.
      expect((await next(third, '2027-01-04')).body).toEqual({ outgoingNumber: '1' });
    });

    it('numbers each department on its own', async () => {
      expect((await addTo(await another())).body.outgoingNumber).toBe('1');
      const reni = await Engineer.create({
        fullName: 'Ренійський Інженер',
        department: 'RENI',
        createdBy: admin.user._id,
      });
      const other = await addTo(await another(elsewhere), { engineer: String(reni._id) });
      expect(other.body.outgoingNumber).toBe('1');
    });

    it('gives simultaneous responses different numbers', async () => {
      const ids = [await another(), await another(), await another(), await another()];
      const results = await Promise.all(ids.map((id) => addTo(id)));
      expect(results.map((res) => res.body.outgoingNumber).sort()).toEqual(['1', '2', '3', '4']);
    });

    it('keeps the number of a cancelled one taken; a change is checked too', async () => {
      const [first, second] = [await another(), await another()];
      const { body: cancelled } = await addTo(first);
      await request(app)
        .post(`${APPLICATIONS}/${first}/responses/${cancelled.id}/cancel`)
        .set(admin.auth)
        .send({ version: 1, reason: 'Помилка' });
      const { body: response } = await addTo(second);
      expect(response.outgoingNumber).toBe('2');
      const change = (outgoingNumber: string) =>
        request(app)
          .patch(`${APPLICATIONS}/${second}/responses/${response.id}`)
          .set(admin.auth)
          .send({ version: 1, outgoingNumber });
      expect((await change('1')).status).toBe(400);
      expect((await change('5')).body.outgoingNumber).toBe('5');
      expect((await next(second, '2026-11-06')).body).toEqual({ outgoingNumber: '2' });
    });

    it('leaves an older number as it is while other fields change', async () => {
      const id = await another();
      const { body: response } = await addTo(id);
      await ApplicationResponse.updateOne(
        { _id: response.id },
        { $set: { outgoingNumber: '125/01-15' }, $unset: { numberYear: 1, department: 1 } },
      );
      const changed = await request(app)
        .patch(`${APPLICATIONS}/${id}/responses/${response.id}`)
        .set(admin.auth)
        .send({ version: 1, responseDate: '2026-11-05' });
      expect(changed.body).toMatchObject({
        outgoingNumber: '125/01-15',
        responseDate: '2026-11-05',
      });
    });
  });

  it('still shows the several responses of an application from before, in date order', async () => {
    const { body: first } = await add();
    const { _id, ...stored } = (await ApplicationResponse.findById(first.id).lean())!;
    expect(String(_id)).toBe(first.id);
    await ApplicationResponse.create({
      ...stored,
      outgoingNumber: 'перша',
      responseDate: new Date('2026-11-03T00:00:00Z'),
    });

    const rows = (await list()).body as { outgoingNumber: string; workingDays: number }[];
    expect(rows.map((row) => row.outgoingNumber)).toEqual(['перша', first.outgoingNumber]);
    // Each may still be changed.
    expect((await patch(first.id, { version: 1, outgoingNumber: '127' })).status).toBe(200);
  });

  it('dates a response between the registration and today', async () => {
    const early = await add({ responseDate: '2026-11-01' });
    expect(early.body.error.details.fieldErrors.responseDate).toEqual([
      'Дата відповіді не може бути раніше дати реєстрації заяви (02.11.2026)',
    ]);
    const future = await add({ responseDate: '2026-11-21' });
    expect(future.body.error.details.fieldErrors.responseDate).toEqual([
      'Дата відповіді не може бути в майбутньому',
    ]);
    expect((await add({ responseDate: '2026-11-02' })).body.workingDays).toBe(0);
  });

  it('is not given by a registrar, who still marks what came of it (2026-12-26)', async () => {
    const refused = await add({}, colleague);
    expect(refused.status).toBe(403);
    expect(refused.body.error.message).toBe('Відповідь надає інженер, на якого розписано заяву');
    expect(await ApplicationResponse.countDocuments()).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'ACCESS_DENIED' })).toBe(1);

    const { body: response } = await add();
    const marked = await patch(response.id, { version: 1, handedOverAt: '2026-11-09' }, colleague);
    expect(marked.status).toBe(200);
    expect(marked.body.handedOverAt).toBe('2026-11-09');
  });

  it('asks for the remarks, which stay out of the audit (2026-12-26)', async () => {
    const missing = await add({ description: ' ' });
    expect(missing.status).toBe(400);
    expect(missing.body.error.details.fieldErrors).toMatchObject({
      description: ['Вкажіть перелік зауважень'],
    });

    const { body: response } = await add({ description: ' Уточнити площу ' });
    expect(response.description).toBe('Уточнити площу');
    const changed = await patch(response.id, { version: 1, description: 'Надати план' });
    expect(changed.body).toMatchObject({ description: 'Надати план', version: 2 });
    const entry = await AuditLog.findOne({ action: 'RESPONSE_UPDATED' }).lean();
    expect((entry!.details as { changes: unknown }).changes).toEqual([{ field: 'description' }]);
    expect((await patch(response.id, { version: 2, description: '' })).status).toBe(400);
  });

  it('still marks a response from before, with no remarks', async () => {
    const { body: response } = await add();
    await ApplicationResponse.updateOne({ _id: response.id }, { $unset: { description: 1 } });
    const marked = await patch(response.id, { version: 1, handedOverAt: '2026-11-09' });
    expect(marked.status).toBe(200);
    expect(marked.body.description).toBeNull();
  });

  it('keeps the response as a Word document, optional (2026-12-26)', async () => {
    const { id } = (await add()).body;
    const url = `${APPLICATIONS}/${applicationId}/responses/${id}/document`;
    const put = (text: string, filename: string) =>
      request(app).put(url).set(owner.auth).attach('document', Buffer.from(text, 'latin1'), {
        filename,
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
    const stored = async () => (await ApplicationResponse.findById(id).lean())!.document!.fileId;
    expect((await put('not a zip', 'Відповідь.docx')).body.error.code).toBe('NOT_DOCX');
    const first = await put('PK\x03\x04first', 'Відповідь.docx');
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ document: { name: 'Відповідь.docx' }, version: 1 });
    const firstFile = await stored();

    expect((await put('PK\x03\x04second', 'Нова.docx')).body.document.name).toBe('Нова.docx');
    expect(existsSync(scanPath(firstFile, 'docx'))).toBe(false);
    const download = await request(app).get(url).set(owner.auth).responseType('blob');
    expect(Buffer.from(download.body as Buffer).toString('latin1')).toContain('second');
    expect((await request(app).get(url).set(elsewhere.auth)).status).toBe(404);

    const secondFile = await stored();
    expect((await request(app).delete(url).set(owner.auth)).body.document).toBeNull();
    expect(existsSync(scanPath(secondFile, 'docx'))).toBe(false);
    expect((await request(app).get(url).set(owner.auth)).status).toBe(404);

    // Deleted for good with the response.
    await put('PK\x03\x04third', 'Відповідь.docx');
    const thirdFile = await stored();
    const removed = await request(app)
      .delete(`${APPLICATIONS}/${applicationId}/responses/${id}`)
      .query({ version: 1 })
      .set(admin.auth);
    expect(removed.status).toBe(204);
    expect(existsSync(scanPath(thirdFile, 'docx'))).toBe(false);
  });

  it('is written to the executor, whoever is asked for; waits for one (2026-12-26)', async () => {
    const waiting = await add({ engineer: undefined });
    expect(waiting.status).toBe(409);
    expect(waiting.body.error.code).toBe('NOT_ASSIGNED');

    const other = await Engineer.create({
      fullName: 'Ткач Ярослав',
      department: 'ODESA',
      createdBy: admin.user._id,
    });
    const assigned = await request(app)
      .put(`${APPLICATIONS}/${applicationId}/assignment`)
      .set(admin.auth)
      .send({ engineerId: String(other._id), version: 1 });
    expect(assigned.status).toBe(200);
    const { body: own } = await add({ engineer: undefined });
    expect(own.engineer.fullName).toBe('Ткач Ярослав');
    await request(app)
      .post(url(`/${own.id}/cancel`))
      .set(owner.auth)
      .send({ version: 1, reason: 'Помилка' });
    const asked = await add({ outgoingNumber: '126', engineer: engineerId });
    expect(asked.body.engineer.fullName).toBe('Ткач Ярослав');
  });

  it("takes an active engineer of the application's department only, while nobody is assigned", async () => {
    const reni = await Engineer.create({
      fullName: 'Ренійський Інженер',
      department: 'RENI',
      createdBy: admin.user._id,
    });
    const retired = await Engineer.create({
      fullName: 'Колишній Інженер',
      department: 'ODESA',
      isActive: false,
      createdBy: admin.user._id,
    });

    expect(
      (await add({ engineer: String(reni._id) })).body.error.details.fieldErrors.engineer,
    ).toEqual(['Оберіть інженера управління заяви']);
    expect(
      (await add({ engineer: String(retired._id) })).body.error.details.fieldErrors.engineer,
    ).toEqual(['Інженера деактивовано: оберіть іншого']);
    expect((await add({ engineer: '0123456789abcdef01234567' })).status).toBe(400);
  });

  it('keeps the name and the choice of an engineer deactivated or renamed later', async () => {
    const { body: response } = await add();
    await request(app)
      .patch(`/api/v1/engineers/${engineerId}`)
      .set(admin.auth)
      .send({ fullName: 'Бойко Андрій Петрович', isActive: false });

    expect((await list()).body[0].engineer).toEqual({ id: engineerId, fullName: 'Бойко Андрій' });
    // Editing another field does not force a new engineer.
    const edited = await patch(response.id, {
      version: 1,
      outgoingNumber: '126',
      engineer: engineerId,
    });
    expect(edited.status).toBe(200);
    expect(edited.body.engineer.fullName).toBe('Бойко Андрій');
  });

  it('edits with the version seen and audits what changed', async () => {
    const { body: response } = await add();
    const other = await Engineer.create({
      fullName: 'Ткач Ярослав',
      department: 'ODESA',
      createdBy: admin.user._id,
    });

    const edited = await patch(response.id, {
      version: 1,
      responseDate: '2026-11-05',
      engineer: String(other._id),
    });
    expect(edited.body).toMatchObject({
      responseDate: '2026-11-05',
      engineer: { fullName: 'Ткач Ярослав' },
      workingDays: 3,
      version: 2,
    });
    expect((await patch(response.id, { version: 1, outgoingNumber: '7' })).status).toBe(409);
    expect(await AuditLog.findOne({ action: 'RESPONSE_UPDATED' }).lean()).toMatchObject({
      details: {
        changes: [
          { field: 'responseDate', from: '2026-11-06', to: '2026-11-05' },
          { field: 'engineer', from: 'Бойко Андрій', to: 'Ткач Ярослав' },
        ],
      },
    });
    // Nothing changed: same version back, no audit entry.
    expect((await patch(response.id, { version: 2, outgoingNumber: '125' })).body.version).toBe(2);
    expect(await AuditLog.countDocuments({ action: 'RESPONSE_UPDATED' })).toBe(1);
  });

  it('records what the customer clarified, by a letter or orally (2026-12-27)', async () => {
    const { body: response } = await add();
    const clarify = (version: number, clarification: unknown) =>
      patch(response.id, { version, clarification });

    // A letter has its incoming number, a talk — what was said.
    expect((await clarify(1, { method: 'LETTER', date: '2026-11-10' })).status).toBe(400);
    expect((await clarify(1, { method: 'ORAL', date: '2026-11-10' })).status).toBe(400);
    expect((await clarify(1, { date: '2026-11-10', note: 'Уточнено' })).status).toBe(400);
    // Not before the response nor in the future.
    const before = await patch(response.id, { version: 1, ...clarifiedOn('2026-11-05') });
    expect(before.body.error.details.fieldErrors.date).toEqual([
      'Уточнення не може бути раніше дати відповіді',
    ]);
    const future = await patch(response.id, { version: 1, ...clarifiedOn('2026-11-21') });
    expect(future.status).toBe(400);

    const letter = await clarify(1, {
      method: 'LETTER',
      incomingNumber: ' 123/05 ',
      date: '2026-11-10',
      note: ' ',
    });
    expect(letter.body.clarification).toEqual({
      method: 'LETTER',
      incomingNumber: '123/05',
      date: '2026-11-10',
      note: null,
      // Entered later than it came: seen beside the date.
      enteredAt: '2026-11-20T09:00:00.000Z',
    });
    // Moving the response after the clarification is refused against the response date.
    const moved = await patch(response.id, { version: 2, responseDate: '2026-11-12' });
    expect(moved.body.error.details.fieldErrors.responseDate).toBeDefined();

    // Corrected to a talk, on a Saturday: no number is left; the text stays out of the audit.
    const oral = await clarify(2, {
      method: 'ORAL',
      incomingNumber: '123/05',
      date: '2026-11-14',
      note: 'Зателефонував',
    });
    expect(oral.body.clarification).toMatchObject({
      method: 'ORAL',
      incomingNumber: null,
      date: '2026-11-14',
      note: 'Зателефонував',
    });
    const journal = await AuditLog.find({ action: 'RESPONSE_UPDATED' }).lean();
    expect(JSON.stringify(journal)).toContain('clarificationNote');
    expect(JSON.stringify(journal)).not.toContain('Зателефонував');

    // Cancelled with a reason: kept, the application waits for another (2026-12-27).
    const cancel = (version: number, reason: string) =>
      request(app)
        .post(`${APPLICATIONS}/${applicationId}/responses/${response.id}/clarification/cancel`)
        .set(owner.auth)
        .send({ version, reason });
    expect((await cancel(3, '')).status).toBe(400);
    const cancelled = await cancel(3, 'Інший замовник');
    expect(cancelled.body.clarification).toBeNull();
    expect(cancelled.body.cancelledClarifications).toMatchObject([
      {
        method: 'ORAL',
        date: '2026-11-14',
        note: 'Зателефонував',
        cancellation: { reason: 'Інший замовник', by: { id: String(owner.user._id) } },
      },
    ]);
    const stored = (await ApplicationResponse.findById(response.id).lean())!;
    expect(stored.documentsReceivedAt).toBeUndefined();
    expect(stored.clarificationNote).toBeUndefined();
    expect(JSON.stringify(await AuditLog.find().lean())).not.toContain('Інший замовник');
    expect((await cancel(4, 'Ще раз')).body.error.code).toBe('NO_CLARIFICATION');

    // Deleted for good by an admin only.
    await patch(response.id, { version: 4, ...clarifiedOn('2026-11-12') });
    expect((await clarify(5, null)).status).toBe(403);
    const deleted = await request(app)
      .patch(`${APPLICATIONS}/${applicationId}/responses/${response.id}`)
      .set(admin.auth)
      .send({ version: 5, clarification: null });
    expect(deleted.body.clarification).toBeNull();
    expect(deleted.body.cancelledClarifications).toHaveLength(1);
  });

  it('tells the end of the TU term by the day of the clarification (2026-12-27)', async () => {
    const { body: response } = await add();
    const due = async (date: string) =>
      (
        await request(app)
          .get(`${APPLICATIONS}/${applicationId}/responses/${response.id}/clarification-due`)
          .query({ date })
          .set(owner.auth)
      ).body as { dueDate: string | null };
    const first = await due('2026-11-10');
    // One working day later, and so is the end; a weekend counts as the Friday before it.
    const second = await due('2026-11-11');
    expect(first.dueDate! < second.dueDate!).toBe(true);
    expect(await due('2026-11-14')).toEqual(await due('2026-11-13'));
    // The same day the card shows once it is saved.
    await patch(response.id, { version: 1, ...clarifiedOn('2026-11-10') });
    const card = await request(app)
      .get(`${APPLICATIONS}/${applicationId}/processing`)
      .set(owner.auth);
    expect(card.body.deadlines.tu.dueDate).toBe(first.dueDate);
  });

  it('marks how the customer got it: by email, then in person (2026-12-11)', async () => {
    const { body: response } = await add();

    // Only to an address the application has; not before the response nor in the future.
    const stranger = await patch(response.id, {
      version: 1,
      emailSentAt: '2026-11-10',
      emailSentTo: 'someone@else.ua',
    });
    expect(stranger.body.error.details.fieldErrors.emailSentTo).toEqual([
      'Цієї адреси немає в заяві',
    ]);
    const early = await patch(response.id, {
      version: 1,
      emailSentAt: '2026-11-05',
      emailSentTo: 'office@example.ua',
    });
    expect(early.body.error.details.fieldErrors.emailSentAt).toEqual([
      'Відповідь не можна надіслати раніше її дати',
    ]);
    const future = await patch(response.id, { version: 1, handedOverAt: '2026-11-21' });
    expect(future.body.error.details.fieldErrors.handedOverAt).toEqual([
      'Дата отримання не може бути в майбутньому',
    ]);

    const sent = await patch(response.id, {
      version: 1,
      emailSentAt: '2026-11-10',
      emailSentTo: 'Office@Example.ua',
    });
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({
      emailSentAt: '2026-11-10',
      emailSentTo: 'office@example.ua',
      handedOverAt: null,
    });
    // Then collected in person: both marks stay.
    const handed = await patch(response.id, { version: 2, handedOverAt: '2026-11-13' });
    expect(handed.body).toMatchObject({ emailSentAt: '2026-11-10', handedOverAt: '2026-11-13' });

    // In the history with the address; in the audit without it.
    const history = await ApplicationChange.find({ action: 'UPDATED', 'document.kind': 'RESPONSE' })
      .sort({ _id: 1 })
      .lean();
    expect(history[0]!.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'emailSentAt', newValue: '2026-11-10' }),
        expect.objectContaining({ field: 'emailSentTo', newValue: 'office@example.ua' }),
      ]),
    );
    const audit = await AuditLog.findOne({ action: 'RESPONSE_UPDATED' }).sort({ _id: 1 }).lean();
    expect(JSON.stringify(audit!.details)).not.toContain('office@example.ua');

    // A mark entered by mistake is cleared; the address goes with its date.
    const cleared = await patch(response.id, { version: 3, emailSentAt: null });
    expect(cleared.body).toMatchObject({ emailSentAt: null, emailSentTo: null });
    const stored = (await ApplicationResponse.findById(response.id).lean())!;
    expect(stored.emailSentTo).toBeUndefined();
    expect(stored.handedOverAt).toBeDefined();
  });

  it('cancels with a reason instead of deleting; only an admin restores', async () => {
    const { body: response } = await add();
    const cancel = (body: Record<string, unknown>, who = owner) =>
      request(app)
        .post(url(`/${response.id}/cancel`))
        .set(who.auth)
        .send(body);
    const restore = (who: ApiSession, version: number) =>
      request(app)
        .post(url(`/${response.id}/restore`))
        .set(who.auth)
        .send({ version });

    expect((await cancel({ version: 1, reason: '' })).status).toBe(400);
    const cancelled = await cancel({ version: 1, reason: 'Внесено помилково' });
    expect(cancelled.body.cancellation).toMatchObject({
      reason: 'Внесено помилково',
      by: { id: owner.user.id },
    });
    expect((await list()).body).toHaveLength(1);
    expect((await patch(response.id, { version: 2, outgoingNumber: '7' })).body.error.code).toBe(
      'DOCUMENT_CANCELLED',
    );
    expect((await cancel({ version: 2, reason: 'Ще раз' })).status).toBe(409);

    expect((await restore(owner, 2)).status).toBe(403);
    const restored = await restore(admin, 2);
    expect(restored.body).toMatchObject({ cancellation: null, version: 3 });

    const actions = (
      await AuditLog.find({ entityType: 'ApplicationResponse' }).sort({ createdAt: 1 }).lean()
    ).map((entry) => entry.action);
    expect(actions).toEqual(['RESPONSE_CREATED', 'RESPONSE_CANCELLED', 'RESPONSE_RESTORED']);
    // The free-text reason stays out of the journal.
    expect(
      JSON.stringify(await AuditLog.find({ action: 'RESPONSE_CANCELLED' }).lean()),
    ).not.toContain('помилково');
  });

  it('is deleted for good by an admin only, with the version seen; the stage follows', async () => {
    const { body: response } = await add();
    const remove = (who: ApiSession, version: unknown) =>
      request(app)
        .delete(url(`/${response.id}`))
        .query(version === undefined ? {} : { version })
        .set(who.auth);
    const application = async () =>
      (await request(app).get(`${APPLICATIONS}/${applicationId}`).set(admin.auth)).body as {
        stage: string;
      };
    expect((await application()).stage).toBe('RESPONDED');

    expect((await remove(owner, 1)).status).toBe(403);
    expect((await remove(admin, undefined)).status).toBe(400);
    expect((await remove(admin, 2)).body.error.code).toBe('VERSION_CONFLICT');
    expect((await remove(admin, 1)).status).toBe(204);

    expect(await ApplicationResponse.countDocuments()).toBe(0);
    expect((await list()).body).toEqual([]);
    expect((await application()).stage).toBe('REGISTERED');
    expect((await remove(admin, 1)).status).toBe(404);
    const entry = await AuditLog.findOne({ action: 'RESPONSE_DELETED' }).lean();
    expect(entry).toMatchObject({
      actor: admin.user._id,
      entityType: 'ApplicationResponse',
      details: { applicationId, outgoingNumber: '125' },
    });
  });

  it('hides another department’s application entirely and freezes an annulled one', async () => {
    const { body: response } = await add();

    expect((await list(elsewhere)).status).toBe(404);
    expect((await add({}, elsewhere)).status).toBe(404);
    expect((await patch(response.id, { version: 1, outgoingNumber: '7' }, elsewhere)).status).toBe(
      404,
    );
    expect((await list(admin)).body).toHaveLength(1);

    await request(app)
      .post(`${APPLICATIONS}/${applicationId}/annul`)
      .set(owner.auth)
      .send({ reason: 'Замовник відкликав', version: 1 });
    expect((await add()).body.error.code).toBe('APPLICATION_ANNULLED');
    expect((await patch(response.id, { version: 1, outgoingNumber: '7' })).status).toBe(409);
    expect((await list()).body).toHaveLength(1);
  });

  it('is deleted with its application', async () => {
    await add();
    const version = (await request(app).get(`${APPLICATIONS}/${applicationId}`).set(admin.auth))
      .body.version as number;

    const res = await request(app)
      .delete(`${APPLICATIONS}/${applicationId}`)
      .query({ version })
      .set(admin.auth);
    expect(res.status).toBe(204);
    expect(await ApplicationResponse.countDocuments()).toBe(0);
  });

  it('refuses another application’s response through this one', async () => {
    const { body: response } = await add();
    const otherApplication = (await registerApplication(app, owner)).id;

    const res = await request(app)
      .patch(`${APPLICATIONS}/${otherApplication}/responses/${response.id}`)
      .set(owner.auth)
      .send({ version: 1, outgoingNumber: '7' });
    expect(res.status).toBe(404);
  });
});
