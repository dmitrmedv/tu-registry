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
import { Engineer } from '../engineers/engineer.model';
import { InstallationOrganization } from '../supervisors/installationOrganization.model';
import { TieIn } from './tieIn.model';

const app = createApp();
const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);

describe('tie-ins (2026-12-06)', () => {
  useTestDb();

  let owner: ApiSession;
  let elsewhere: ApiSession;
  let admin: ApiSession;
  let applicationId: string;
  let svpId: string;

  const base = (id = applicationId) => `${APPLICATIONS}/${id}`;
  const url = (path = '') => `${base()}/tie-ins${path}`;
  const stage = async () => (await request(app).get(base()).set(owner.auth)).body.stage as string;

  async function addTuAndContract(connectionType = 'STANDARD') {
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
        connectionType,
        gasPressure: 'LOW',
        connectionPoint: 'UNDERGROUND',
        customer: 'Франко Іван Якович',
        address: 'м. Одеса, вул. Лесі Українки, 34',
      })
      .expect(201);
    await request(app)
      .post(`${base()}/contracts`)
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

  const upload = (id: string, kind: string, name = 'Схема.pdf') =>
    request(app)
      .put(url(`/${id}/files/${kind}`))
      .set(owner.auth)
      .attach('scan', pdf(kind), { filename: name, contentType: 'application/pdf' });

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
    svpId = String(
      (
        await InstallationOrganization.create({
          name: 'Служба врізок та підключень',
          shortName: 'СВП',
        })
      )._id,
    );
    now.mockReturnValue(new Date('2026-11-20T09:00:00Z'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('needs the valid TU and a contract with the customer', async () => {
    const noTu = await request(app).post(url()).set(owner.auth).send({ organizationId: svpId });
    expect(noTu.body.error.code).toBe('NO_TECHNICAL_CONDITIONS');
  });

  it('enters the tie-in by СВП, then its date: the stage, the timeline, the history', async () => {
    await addTuAndContract();
    const created = await request(app).post(url()).set(owner.auth).send({ organizationId: svpId });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      organization: { id: svpId, shortName: 'СВП' },
      tieInDate: null,
      enteredDate: '2026-11-20',
      scheme: null,
      formN: null,
      act: null,
    });
    const id = created.body.id as string;
    expect(await stage()).not.toBe('TIED_IN');

    // The scheme and the form N at once; the act only after the tie-in.
    expect((await upload(id, 'scheme')).body.scheme).toMatchObject({ name: 'Схема.pdf' });
    expect((await upload(id, 'formN', 'Форма Н.pdf')).status).toBe(200);
    const early = await upload(id, 'act', 'Акт.pdf');
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('NO_TIE_IN_DATE');

    const updated = await request(app)
      .patch(url(`/${id}`))
      .set(owner.auth)
      .send({ organizationId: svpId, tieInDate: '2026-11-19', version: 1 });
    expect(updated.status).toBe(200);
    expect(updated.body.tieInDate).toBe('2026-11-19');
    expect(await stage()).toBe('TIED_IN');
    expect((await upload(id, 'act', 'Акт.pdf')).body.act).toMatchObject({ name: 'Акт.pdf' });

    // The act stands: the date stays.
    const cleared = await request(app)
      .patch(url(`/${id}`))
      .set(owner.auth)
      .send({ organizationId: svpId, tieInDate: '', version: 2 });
    expect(cleared.status).toBe(400);
    expect(cleared.body.error.details.fieldErrors.tieInDate).toBeDefined();

    const processing = await request(app).get(`${base()}/processing`).set(owner.auth);
    expect(processing.body.events).toContainEqual(
      expect.objectContaining({ type: 'TIE_IN', date: '2026-11-19', person: 'СВП' }),
    );
    const history = await ApplicationChange.find({ 'document.kind': 'TIE_IN' }).lean();
    expect(history.map((row) => row.document?.number)).toContain('СВП');
    expect(await AuditLog.countDocuments({ entityType: 'TieIn' })).toBeGreaterThan(0);

    const file = await request(app)
      .get(url(`/${id}/files/act`))
      .set(owner.auth);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toContain('application/pdf');
  });

  it('goes without a tie-in only for a non-standard connection with more capacity', async () => {
    await addTuAndContract();
    const refused = await request(app).post(url()).set(owner.auth).send({ organizationId: 'NONE' });
    expect(refused.status).toBe(400);
    expect(refused.body.error.details.fieldErrors.organizationId).toBeDefined();
  });

  it('records «без врізання» for more capacity, with no date', async () => {
    await addTuAndContract('NON_STANDARD_CAPACITY');
    const withDate = await request(app)
      .post(url())
      .set(owner.auth)
      .send({ organizationId: 'NONE', tieInDate: '2026-11-19' });
    expect(withDate.status).toBe(400);
    const created = await request(app).post(url()).set(owner.auth).send({ organizationId: 'NONE' });
    expect(created.status).toBe(201);
    expect(created.body.organization).toBeNull();
  });

  it('keeps one valid tie-in; cancelled — restored by an admin; others see nothing', async () => {
    await addTuAndContract();
    const first = await request(app).post(url()).set(owner.auth).send({ organizationId: svpId });
    const second = await request(app).post(url()).set(owner.auth).send({ organizationId: svpId });
    expect(second.body.error.code).toBe('DOCUMENT_TAKEN');
    expect((await request(app).get(url()).set(elsewhere.auth)).status).toBe(404);

    const id = first.body.id as string;
    await request(app)
      .post(url(`/${id}/cancel`))
      .set(owner.auth)
      .send({ reason: 'Помилка', version: 1 })
      .expect(200);
    expect((await upload(id, 'scheme')).body.error.code).toBe('DOCUMENT_CANCELLED');
    await request(app).post(url()).set(owner.auth).send({ organizationId: svpId }).expect(201);
    const restored = await request(app)
      .post(url(`/${id}/restore`))
      .set(admin.auth)
      .send({ version: 2 });
    expect(restored.body.error.code).toBe('DOCUMENT_TAKEN');

    await upload((await TieIn.findOne({ active: true }))!._id.toString(), 'scheme');
    await request(app)
      .delete(url(`/${id}`))
      .query({ version: 2 })
      .set(owner.auth)
      .expect(403);
    await request(app)
      .delete(url(`/${id}`))
      .query({ version: 2 })
      .set(admin.auth)
      .expect(204);
    expect(await TieIn.countDocuments()).toBe(1);
  });
});
