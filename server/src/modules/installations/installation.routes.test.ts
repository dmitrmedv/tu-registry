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
import { Engineer } from '../engineers/engineer.model';
import { Signer } from '../signers/signer.model';
import { Subcontractor } from '../subcontractors/subcontractor.model';
import { InstallationOrganization } from '../supervisors/installationOrganization.model';
import { Supervisor } from '../supervisors/supervisor.model';
import { Agreement } from '../agreements/agreement.model';
import { Invoice } from '../invoices/invoice.model';
import { Installation } from './installation.model';

const app = createApp();

describe('installations (2026-12-02)', () => {
  useTestDb();

  let owner: ApiSession;
  let elsewhere: ApiSession;
  let admin: ApiSession;
  let applicationId: string;
  let svpId: string;
  let mdId: string;
  let supervisorId: string;
  let otherSupervisorId: string;

  const base = (id = applicationId) => `${APPLICATIONS}/${id}`;
  const url = (path = '', id = applicationId) => `${base(id)}/installations${path}`;
  const stage = async () => (await request(app).get(base()).set(owner.auth)).body.stage as string;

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
        // Concluded: the stage the application goes back to.
        signedDate: '2026-11-17',
        department: 'ODESA',
        customer: 'Франко Іван Якович',
        address: 'м. Одеса, вул. Лесі Українки, 34',
        ...NON_STANDARD_CONTRACT_TERMS,
      })
      .expect(201);
  }

  const installation = (fields: Record<string, unknown> = {}) => ({
    kind: 'EXTERNAL',
    organizationId: svpId,
    transferDate: '2026-11-18',
    supervisorId,
    workDays: 30,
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
    svpId = String(
      (
        await InstallationOrganization.create({
          name: 'Служба врізок та підключень',
          shortName: 'СВП',
        })
      )._id,
    );
    mdId = String(
      (await InstallationOrganization.create({ name: 'Монтажна дільниця', shortName: 'МД' }))._id,
    );
    supervisorId = String(
      (await Supervisor.create({ organizationId: svpId, fullName: 'Тімофєєв С.О.' }))._id,
    );
    otherSupervisorId = String(
      (await Supervisor.create({ organizationId: mdId, fullName: 'Людковський В.О.' }))._id,
    );
    now.mockReturnValue(new Date('2026-11-20T09:00:00Z'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('needs the valid TU and a contract with the customer', async () => {
    const noTu = await request(app).post(url()).set(owner.auth).send(installation());
    expect(noTu.status).toBe(409);
    expect(noTu.body.error.code).toBe('NO_TECHNICAL_CONDITIONS');
  });

  it('hands the works to СВП: the term, the stage, the timeline', async () => {
    await addTuAndContract();
    const created = await request(app).post(url()).set(owner.auth).send(installation());
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      kind: 'EXTERNAL',
      organization: { id: svpId, name: 'Служба врізок та підключень', shortName: 'СВП' },
      transferDate: '2026-11-18',
      supervisor: { id: supervisorId, fullName: 'Тімофєєв С.О.' },
      workDays: 30,
      dueDate: '2026-12-18',
      overdueDays: 0,
      cancellation: null,
    });
    expect(await stage()).toBe('INSTALLATION');
    const processing = await request(app).get(`${base()}/processing`).set(owner.auth);
    expect(processing.body.events).toContainEqual(
      expect.objectContaining({
        type: 'INSTALLATION',
        date: '2026-11-18',
        number: null,
        person: 'СВП, Тімофєєв С.О.',
      }),
    );

    // Past the term: overdue by calendar days (Kyiv).
    vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-12-21T09:00:00Z'));
    const list = await request(app).get(url()).set(owner.auth);
    expect(list.body[0].overdueDays).toBe(3);

    // One valid of each kind: the internal networks asked for later go beside the external ones.
    const again = await request(app).post(url()).set(owner.auth).send(installation());
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('DOCUMENT_TAKEN');
    const internal = await request(app)
      .post(url())
      .set(owner.auth)
      .send(installation({ kind: 'INTERNAL' }));
    expect(internal.status).toBe(201);
    const twice = await request(app)
      .post(url())
      .set(owner.auth)
      .send(installation({ kind: 'INTERNAL' }));
    expect(twice.status).toBe(409);
    // Nor the external one made internal while the internal one is in force.
    const toInternal = await request(app)
      .patch(url(`/${created.body.id}`))
      .set(owner.auth)
      .send(installation({ kind: 'INTERNAL', version: created.body.version }));
    expect(toInternal.status).toBe(409);
    expect(toInternal.body.error.code).toBe('DOCUMENT_TAKEN');
  });

  it('the external networks: a subcontractor’s or own; the internal ones go with it', async () => {
    await addTuAndContract();
    await Signer.create({
      department: 'ODESA',
      person: 'технічного директора Ладиги М.В.',
      name: 'М.В. Ладига',
      documents: ['SUBCONTRACT'],
      defaultFor: ['SUBCONTRACT'],
    });
    const subcontractor = await Subcontractor.create({
      name: 'ТОВ «Спецмонтаж»',
      vatPayer: false,
      director: 'Хаджиоглов І.Л.',
      directorGenitive: 'Хаджиоглова І.Л.',
      createdBy: admin.user._id,
    });
    const subcontract = await request(app)
      .post(`${base()}/subcontracts`)
      .set(owner.auth)
      .send({
        contractNumber: '1',
        contractDate: '2026-11-18',
        amount: '100',
        workDays: 10,
        subcontractorId: String(subcontractor._id),
      });
    expect(subcontract.status).toBe(201);
    const refused = await request(app).post(url()).set(owner.auth).send(installation());
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('SUBCONTRACT_IN_FORCE');
    // The internal networks by own fitters, the external ones by the subcontractor.
    const internal = await request(app)
      .post(url())
      .set(owner.auth)
      .send(installation({ kind: 'INTERNAL' }));
    expect(internal.status).toBe(201);
    const toExternal = await request(app)
      .patch(url(`/${internal.body.id}`))
      .set(owner.auth)
      .send(installation({ version: internal.body.version }));
    expect(toExternal.status).toBe(409);
    expect(toExternal.body.error.code).toBe('SUBCONTRACT_IN_FORCE');
    await request(app)
      .post(url(`/${internal.body.id}/cancel`))
      .set(owner.auth)
      .send({ reason: 'Помилка', version: internal.body.version })
      .expect(200);

    await request(app)
      .post(`${base()}/subcontracts/${subcontract.body.id}/cancel`)
      .set(owner.auth)
      .send({ reason: 'Власними силами', version: subcontract.body.version })
      .expect(200);
    const created = await request(app).post(url()).set(owner.auth).send(installation());
    expect(created.status).toBe(201);

    // The other way round: no subcontract while the installation is in force.
    const restored = await request(app)
      .post(`${base()}/subcontracts/${subcontract.body.id}/restore`)
      .set(admin.auth)
      .send({ version: subcontract.body.version + 1 });
    expect(restored.status).toBe(409);
    expect(restored.body.error.code).toBe('INSTALLATION_IN_FORCE');
  });

  /** A calculation with its valid agreement, as their modules leave them (2026-12-13). */
  const agreedCalculation = async (agreementNumber: number) => {
    const appId = new Types.ObjectId(applicationId);
    const { insertedId } = await Invoice.collection.insertOne({
      applicationId: appId,
      agreementNumber,
    });
    await Agreement.collection.insertOne({
      applicationId: appId,
      invoiceId: insertedId,
      agreementNumber,
      active: true,
    });
    return String(insertedId);
  };

  it('a reconstruction is a reconstruction only', async () => {
    await addTuAndContract(applicationId, 'RECONSTRUCTION');
    const invoiceId = await agreedCalculation(1);
    const external = await request(app)
      .post(url())
      .set(owner.auth)
      .send(installation({ invoiceId }));
    expect(external.status).toBe(400);
    expect(external.body.error.details.fieldErrors.kind).toBeDefined();
    const created = await request(app)
      .post(url())
      .set(owner.auth)
      .send(installation({ kind: 'RECONSTRUCTION', invoiceId }));
    expect(created.status).toBe(201);
    expect(created.body.kind).toBe('RECONSTRUCTION');
  });

  it('the external networks per queue: made to an agreement, a subcontractor or own fitters (2026-12-13)', async () => {
    await addTuAndContract(applicationId, 'NON_STANDARD');
    await Signer.create({
      department: 'ODESA',
      person: 'технічного директора Ладиги М.В.',
      name: 'М.В. Ладига',
      documents: ['SUBCONTRACT'],
      defaultFor: ['SUBCONTRACT'],
    });
    const subcontractor = await Subcontractor.create({
      name: 'ТОВ «Спецмонтаж»',
      vatPayer: false,
      director: 'Хаджиоглов І.Л.',
      directorGenitive: 'Хаджиоглова І.Л.',
      createdBy: admin.user._id,
    });
    const first = await agreedCalculation(1);
    const second = await agreedCalculation(2);
    const subcontract = (invoiceId: string, contractNumber: string) =>
      request(app)
        .post(`${base()}/subcontracts`)
        .set(owner.auth)
        .send({
          contractNumber,
          contractDate: '2026-11-18',
          amount: '100',
          workDays: 10,
          subcontractorId: String(subcontractor._id),
          invoiceId,
        });
    const add = (fields: Record<string, unknown>) =>
      request(app).post(url()).set(owner.auth).send(installation(fields));

    expect((await add({})).body.error.details.fieldErrors).toEqual({
      invoiceId: ['Оберіть додаткову угоду'],
    });
    expect((await add({ kind: 'INTERNAL', invoiceId: first })).status).toBe(400);
    // The first queue by a subcontractor, the second by own fitters.
    expect((await subcontract(first, '1')).status).toBe(201);
    expect((await add({ invoiceId: first })).body.error.code).toBe('SUBCONTRACT_IN_FORCE');
    const own = await add({ invoiceId: second });
    expect(own.status).toBe(201);
    expect(own.body.invoiceId).toBe(second);
    const audit = await AuditLog.findOne({ action: 'INSTALLATION_CREATED' }).lean();
    expect(audit!.details).toMatchObject({ agreement: 'дод. угода № 2' });
    const again = await add({
      invoiceId: second,
      organizationId: mdId,
      supervisorId: otherSupervisorId,
    });
    expect(again.body.error.code).toBe('DOCUMENT_TAKEN');
    expect(again.body.error.message).toMatch(/^До цієї додаткової угоди вже є чинний монтаж/);
    expect((await subcontract(second, '2')).body.error.code).toBe('INSTALLATION_IN_FORCE');
    // The internal networks stay the application's: one, without an agreement.
    expect((await add({ kind: 'INTERNAL' })).status).toBe(201);
  });

  it('refuses a deactivated person, one of another organization, a future date and a stranger', async () => {
    await addTuAndContract();
    const otherOrganization = await request(app)
      .post(url())
      .set(owner.auth)
      .send(installation({ supervisorId: otherSupervisorId }));
    expect(otherOrganization.status).toBe(400);
    expect(otherOrganization.body.error.details.fieldErrors.supervisorId).toEqual([
      'Відповідальна особа не з обраної монтажної організації',
    ]);
    await Supervisor.updateOne({ _id: otherSupervisorId }, { isActive: false });
    const inactive = await request(app)
      .post(url())
      .set(owner.auth)
      .send(installation({ organizationId: mdId, supervisorId: otherSupervisorId }));
    expect(inactive.status).toBe(400);
    expect(inactive.body.error.details.fieldErrors.supervisorId).toBeDefined();
    const future = await request(app)
      .post(url())
      .set(owner.auth)
      .send(installation({ transferDate: '2026-11-23' }));
    expect(future.status).toBe(400);
    expect(future.body.error.details.fieldErrors.transferDate).toBeDefined();
    const stranger = await request(app).get(url()).set(elsewhere.auth);
    expect(stranger.status).toBe(404);
  });

  it('changes, journals, cancels and is deleted by an admin only', async () => {
    await addTuAndContract();
    const created = (await request(app).post(url()).set(owner.auth).send(installation())).body;
    const changed = await request(app)
      .patch(url(`/${created.id}`))
      .set(owner.auth)
      .send(
        installation({
          kind: 'INTERNAL',
          organizationId: mdId,
          supervisorId: otherSupervisorId,
          workDays: 45,
          version: created.version,
        }),
      );
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({
      kind: 'INTERNAL',
      organization: { id: mdId, shortName: 'МД' },
      supervisor: { fullName: 'Людковський В.О.' },
      dueDate: '2027-01-02',
    });
    expect(await stage()).toBe('INSTALLATION');
    const history = await ApplicationChange.findOne({
      'document.kind': 'INSTALLATION',
      action: 'UPDATED',
    }).lean();
    expect(history?.document?.number).toBe('внутрішні мережі, МД');
    expect(history?.changes.map((change) => change.field).sort()).toEqual([
      'kind',
      'organization',
      'supervisor',
      'workDays',
    ]);

    const stale = await request(app)
      .patch(url(`/${created.id}`))
      .set(owner.auth)
      .send(installation({ version: created.version }));
    expect(stale.status).toBe(409);

    const cancelled = await request(app)
      .post(url(`/${created.id}/cancel`))
      .set(owner.auth)
      .send({ reason: 'Передумали', version: changed.body.version });
    expect(cancelled.body.cancellation.reason).toBe('Передумали');
    expect(await stage()).toBe('CONTRACT_SIGNED');

    const byOwner = await request(app)
      .delete(url(`/${created.id}`))
      .query({ version: cancelled.body.version })
      .set(owner.auth);
    expect(byOwner.status).toBe(403);
    await request(app)
      .delete(url(`/${created.id}`))
      .query({ version: cancelled.body.version })
      .set(admin.auth)
      .expect(204);
    expect(await Installation.countDocuments()).toBe(0);
    expect(
      (await AuditLog.find({ entityType: 'Installation' }).lean()).map((row) => row.action),
    ).toEqual([
      'INSTALLATION_CREATED',
      'INSTALLATION_UPDATED',
      'INSTALLATION_CANCELLED',
      'INSTALLATION_DELETED',
    ]);
  });

  it('goes with its application', async () => {
    await addTuAndContract();
    await request(app).post(url()).set(owner.auth).send(installation()).expect(201);
    const current = (await request(app).get(base()).set(owner.auth)).body;
    await request(app)
      .delete(base())
      .query({ version: current.version })
      .set(admin.auth)
      .expect(204);
    expect(await Installation.countDocuments()).toBe(0);
  });
});
