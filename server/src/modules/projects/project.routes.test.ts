import { existsSync } from 'node:fs';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app';
import {
  APPLICATIONS,
  type ApiSession,
  designOrganizationId,
  registerApplication,
  signedInWithAuth,
} from '../../test/applications';
import { useTestDb } from '../../test/db';
import { clock } from '../../utils/clock';
import { ApplicationChange } from '../applications/applicationChange.model';
import { AuditLog } from '../audit/auditLog.model';
import { CalendarDay } from '../calendar/calendarDay.model';
import { Engineer } from '../engineers/engineer.model';
import { Estimate } from '../estimates/estimate.model';
import { scanPath } from '../scans/scan.storage';
import { Project } from './project.model';

const app = createApp();
const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);
const imd = (text: string) => Buffer.from(`IMD ${text}`);

describe('projects', () => {
  useTestDb();

  let owner: ApiSession;
  let elsewhere: ApiSession;
  let admin: ApiSession;
  let applicationId: string;
  let tuEngineerId: string;
  let otherEngineerId: string;

  const engineer = async (fullName: string) =>
    String(
      (await Engineer.create({ fullName, department: 'ODESA', createdBy: admin.user._id }))._id,
    );
  const addTu = () =>
    request(app)
      .post(`${APPLICATIONS}/${applicationId}/technical-conditions`)
      .set(owner.auth)
      .send({
        tuNumber: '32',
        objectName: 'Житловий будинок',
        functionalPurpose: 'Опалення, гаряче водопостачання, приготування їжі',
        capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
        objectConnectionPoint: 'Вузол обліку на фасаді будинку',
        meteringPoint: 'Лічильник на фасаді будинку',
        preparedDate: '2026-11-16',
        engineer: tuEngineerId,
        gasFlow: '2,5',
        connectionType: 'NON_STANDARD',
        gasPressure: 'LOW',
        connectionPoint: 'UNDERGROUND',
      });

  beforeEach(async () => {
    // Registered on 02.11.2026, TU of 16.11, today 21.11.
    const now = vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-11-02T09:00:00Z'));
    owner = await signedInWithAuth(app, { login: 'owner' });
    elsewhere = await signedInWithAuth(app, { login: 'elsewhere', department: 'RENI' });
    admin = await signedInWithAuth(app, { login: 'boss', role: 'ADMIN' });
    applicationId = (await registerApplication(app, owner)).id;
    tuEngineerId = await engineer('Бойко Андрій');
    otherEngineerId = await engineer('Коваль Олена');
    now.mockReturnValue(new Date('2026-11-21T09:00:00Z'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const url = (path = '') => `${APPLICATIONS}/${applicationId}/projects${path}`;
  const create = async (body: Record<string, unknown> = {}, who = owner) =>
    request(app)
      .post(url())
      .set(who.auth)
      .send({
        approvalNumber: '125/П',
        approvalDate: '2026-11-18',
        designOrganizationId: await designOrganizationId(),
        ...body,
      });

  /** An estimate of the valid project with its IMD file: the file's id. */
  const addEstimateWithImd = async () => {
    const { id } = (
      await request(app)
        .post(`${APPLICATIONS}/${applicationId}/estimates`)
        .set(owner.auth)
        .send({ queue: 1 })
    ).body;
    await request(app)
      .put(`${APPLICATIONS}/${applicationId}/estimates/${id}/files/imd`)
      .set(owner.auth)
      .attach('imd', imd('x'), { filename: 'x.imd', contentType: 'application/octet-stream' });
    return (await Estimate.findById(id).lean())!.imd!.fileId;
  };

  it('needs valid technical conditions and takes their engineer by default', async () => {
    expect((await create()).body.error.code).toBe('NO_TECHNICAL_CONDITIONS');
    await addTu();

    const res = await create();

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      approvalNumber: '125/П',
      approvalDate: '2026-11-18',
      engineer: { id: tuEngineerId, fullName: 'Бойко Андрій' },
      scan: null,
    });
    expect((await request(app).get(url()).set(elsewhere.auth)).status).toBe(404);
    expect(await ApplicationChange.exists({ 'document.kind': 'PROJECT' })).toBeTruthy();
    const audit = (await AuditLog.findOne({ action: 'PROJECT_CREATED' }).lean())!;
    expect(audit.entityType).toBe('Project');
    expect(audit.details).toMatchObject({ approvalNumber: '125/П' });
    const timeline = await request(app)
      .get(`${APPLICATIONS}/${applicationId}/processing`)
      .set(owner.auth);
    expect(timeline.body.events.at(-1)).toMatchObject({ type: 'PROJECT', number: '125/П' });

    // The invoice's term as its date is typed: both days counted, as in Excel.
    const term = (date: string, who = owner) =>
      request(app)
        .get(url(`/${res.body.id}/invoice-term`))
        .query({ date })
        .set(who.auth);
    expect((await term('2026-11-18')).body).toEqual({ workingDays: 1, norm: 10, overdueBy: 0 });
    expect((await term('2026-12-01')).body).toEqual({ workingDays: 10, norm: 10, overdueBy: 0 });
    expect((await term('2026-12-02')).body).toEqual({ workingDays: 11, norm: 10, overdueBy: 1 });
    expect((await term('учора')).status).toBe(400);
    expect((await term('2026-12-01', elsewhere)).status).toBe(404);

    // The approval day itself declared off: it is not counted either.
    await CalendarDay.create({
      _id: '2026-11-18',
      kind: 'NON_WORKING',
      description: 'Вихідний',
      createdBy: owner.user._id,
      updatedBy: owner.user._id,
    });
    expect((await term('2026-11-18')).body).toEqual({ workingDays: 0, norm: 10, overdueBy: 0 });
    expect((await term('2026-12-02')).body).toEqual({ workingDays: 10, norm: 10, overdueBy: 0 });
  });

  it('keeps one valid project and checks the dates', async () => {
    await addTu();
    expect((await create({ approvalDate: '2026-10-01' })).status).toBe(400);
    // A day off by the calendar is refused (2026-11-22); a Saturday worked is not.
    const saturday = await create({ approvalDate: '2026-11-14' });
    expect(saturday.status).toBe(400);
    expect(saturday.body.error.details.fieldErrors.approvalDate).toEqual(['Неробочий день!']);
    await CalendarDay.create({
      _id: '2026-11-14',
      kind: 'WORKING',
      description: 'Відпрацювання',
      createdBy: owner.user._id,
      updatedBy: owner.user._id,
    });
    // The estimate is a document of its own now: its fields are refused here.
    expect((await create({ estimateCheckDate: '2026-11-19' })).status).toBe(400);
    const { id } = (await create({ engineer: otherEngineerId, approvalDate: '2026-11-14' })).body;
    expect((await create()).body.error.code).toBe('DOCUMENT_TAKEN');

    const edit = await request(app)
      .patch(url(`/${id}`))
      .set(owner.auth)
      .send({ version: 1, approvalNumber: '126/П' });
    expect(edit.body).toMatchObject({
      approvalNumber: '126/П',
      engineer: { fullName: 'Коваль Олена' },
      version: 2,
    });
    const stale = await request(app)
      .patch(url(`/${id}`))
      .set(owner.auth)
      .send({ version: 1, approvalNumber: '127/П' });
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
  });

  it('takes the design organization from the register, with a license valid today', async () => {
    await addTu();
    // Today is 21.11.2026 in Kyiv: a license to the 20th has run out, one to the 21st has not.
    const expired = await designOrganizationId('ТОВ «Застара»', '2026-11-20');
    const lastDay = await designOrganizationId('ТОВ «Сьогодні»', '2026-11-21');
    const refused = await create({ designOrganizationId: expired });
    expect(refused.status).toBe(400);
    expect(refused.body.error.details.fieldErrors.designOrganizationId).toEqual([
      'Ліцензія проєктної організації закінчилась 20.11.2026',
    ]);
    const unknown = await create({ designOrganizationId: 'ffffffffffffffffffffffff' });
    expect(unknown.body.error.details.fieldErrors.designOrganizationId).toEqual([
      'Проєктну організацію не знайдено',
    ]);
    expect((await create({ designOrganizationId: undefined })).status).toBe(400);

    const { body } = await create({ designOrganizationId: lastDay });
    expect(body).toMatchObject({
      designOrganization: 'ТОВ «Сьогодні»',
      designOrganizationId: lastDay,
    });
    const patch = (input: Record<string, unknown>) =>
      request(app)
        .patch(url(`/${body.id}`))
        .set(owner.auth)
        .send(input);
    expect((await patch({ version: 1, designOrganizationId: expired })).status).toBe(400);

    // Its own organization's license ran out since: the project is still changed.
    vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-11-23T09:00:00Z'));
    const later = await patch({ version: 1, designOrganizationId: lastDay, approvalNumber: '7' });
    expect(later.status).toBe(200);
    expect(later.body).toMatchObject({ approvalNumber: '7', designOrganization: 'ТОВ «Сьогодні»' });

    // Another one, valid: the name is copied, the change goes to the history.
    const other = await designOrganizationId();
    const changed = await patch({ version: 2, designOrganizationId: other });
    expect(changed.body).toMatchObject({
      designOrganization: 'ТОВ «Проєктбуд»',
      designOrganizationId: other,
    });
    expect(
      (await AuditLog.findOne({ action: 'PROJECT_UPDATED' }).sort({ _id: -1 }).lean())!.details,
    ).toMatchObject({
      changes: [{ field: 'designOrganization', from: 'ТОВ «Сьогодні»', to: 'ТОВ «Проєктбуд»' }],
    });
  });

  it('keeps showing and changing a project whose organization was typed in', async () => {
    await addTu();
    const { id } = (await create()).body;
    await Project.updateOne(
      { _id: id },
      { $set: { designOrganization: 'ПП «Старий запис»' }, $unset: { designOrganizationId: 1 } },
    );
    const [listed] = (await request(app).get(url()).set(owner.auth)).body;
    expect(listed).toMatchObject({
      designOrganization: 'ПП «Старий запис»',
      designOrganizationId: null,
    });

    const edit = await request(app)
      .patch(url(`/${id}`))
      .set(owner.auth)
      .send({ version: 1, approvalNumber: '200/П' });
    expect(edit.status).toBe(200);
    expect(edit.body).toMatchObject({
      approvalNumber: '200/П',
      designOrganization: 'ПП «Старий запис»',
      designOrganizationId: null,
    });
    // The free text is no longer taken.
    const typed = await request(app)
      .patch(url(`/${id}`))
      .set(owner.auth)
      .send({ version: 2, designOrganization: 'ТОВ «Нова»' });
    expect(typed.status).toBe(400);
  });

  it('keeps the project scan with the replaced ones', async () => {
    await addTu();
    const { id } = (await create()).body;
    const put = (path: string, field: string, file: Buffer, name: string, type: string) =>
      request(app)
        .put(url(`/${id}${path}`))
        .set(owner.auth)
        .attach(field, file, { filename: name, contentType: type });

    expect((await put('/scan', 'scan', pdf('1'), 'Проєкт.pdf', 'application/pdf')).status).toBe(
      200,
    );
    const second = await put('/scan', 'scan', pdf('2'), 'Проєкт 2.pdf', 'application/pdf');
    expect(second.body.scan).toMatchObject({ name: 'Проєкт 2.pdf' });
    expect(second.body.previousScans).toHaveLength(1);
  });

  it('is cancelled, restored and deleted with its files by an admin only', async () => {
    await addTu();
    const { id } = (await create()).body;
    const file = await addEstimateWithImd();

    const cancelled = await request(app)
      .post(url(`/${id}/cancel`))
      .set(owner.auth)
      .send({ reason: 'Помилка в даних', version: 1 });
    expect(cancelled.body.cancellation).toMatchObject({ reason: 'Помилка в даних' });
    expect((await create({ approvalNumber: '200/П' })).status).toBe(201);
    expect(
      (
        await request(app)
          .post(url(`/${id}/restore`))
          .set(admin.auth)
          .send({ version: 2 })
      ).status,
    ).toBe(409);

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
    expect(await Project.countDocuments()).toBe(1);
    expect(await Estimate.countDocuments()).toBe(0);
    expect(existsSync(scanPath(file, 'imd'))).toBe(false);
    expect(await AuditLog.exists({ action: 'PROJECT_DELETED' })).toBeTruthy();
  });

  it('goes with its application', async () => {
    await addTu();
    await create();
    const file = await addEstimateWithImd();

    const res = await request(app)
      .delete(`${APPLICATIONS}/${applicationId}`)
      .query({ version: 1 })
      .set(admin.auth);

    expect(res.status).toBe(204);
    expect(await Project.countDocuments()).toBe(0);
    expect(await Estimate.countDocuments()).toBe(0);
    expect(existsSync(scanPath(file, 'imd'))).toBe(false);
  });
});
