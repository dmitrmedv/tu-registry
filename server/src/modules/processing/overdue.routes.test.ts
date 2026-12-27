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
import { Engineer } from '../engineers/engineer.model';

const app = createApp();

/** Decision 104, stage 3 (2026-12-19): documents past their term. */
describe('documents past their term', () => {
  useTestDb();

  let now: MockInstance<() => Date>;
  let head: ApiSession;
  let engineer: ApiSession;
  let applicationId: string;
  let engineerId: string;

  beforeEach(async () => {
    // Registered on Monday 02.11.2026: the response is due 09.11, the TU (no pause) 16.11.
    now = vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-11-02T09:00:00Z'));
    const registrar = await signedInWithAuth(app, { login: 'owner' });
    head = await signedInWithAuth(app, { login: 'head', role: 'VTV_HEAD', department: 'RENI' });
    engineer = await signedInWithAuth(app, { login: 'boiko', role: 'ENGINEER' });
    applicationId = (await registerApplication(app, registrar)).id;
    engineerId = String(
      (
        await Engineer.create({
          fullName: 'Бойко Андрій',
          department: 'ODESA',
          userId: engineer.user._id,
          createdBy: head.user._id,
        })
      )._id,
    );
    const assigned = await request(app)
      .put(`${APPLICATIONS}/${applicationId}/assignment`)
      .set(head.auth)
      .send({ engineerId, version: 1 });
    expect(assigned.status).toBe(200);
    now.mockReturnValue(new Date('2026-11-30T09:00:00Z'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const at = (path: string) => `${APPLICATIONS}/${applicationId}${path}`;
  const respond = (body: Record<string, unknown>, who: ApiSession) =>
    request(app)
      .post(at('/responses'))
      .set(who.auth)
      .send({ outgoingNumber: '125', engineer: engineerId, ...RESPONSE_REMARKS, ...body });
  const prepare = (body: Record<string, unknown>, who: ApiSession) =>
    request(app)
      .post(at('/technical-conditions'))
      .set(who.auth)
      .send({
        tuNumber: '32',
        gasFlow: '2,5',
        connectionType: 'STANDARD',
        gasPressure: 'LOW',
        connectionPoint: 'UNDERGROUND',
        objectName: 'Житловий будинок',
        functionalPurpose: 'Опалення',
        capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
        objectConnectionPoint: 'Вузол обліку на фасаді будинку',
        meteringPoint: 'Лічильник на фасаді будинку',
        engineer: engineerId,
        ...body,
      });

  it('stops an engineer; the head saves it with the reason, kept in history and the timeline', async () => {
    // Tuesday 10.11: day 6 of 5.
    const late = await respond({ responseDate: '2026-11-10' }, engineer);
    expect(late.status).toBe(409);
    expect(late.body.error).toMatchObject({
      code: 'DEADLINE_EXPIRED',
      message:
        'Строк надання відповіді минув 09.11.2026: зберегти може лише начальник ВТВ із зазначенням причини',
    });
    // Even with a reason.
    expect(
      (await respond({ responseDate: '2026-11-10', overdueReason: 'Так' }, engineer)).status,
    ).toBe(409);

    const noReason = await respond({ responseDate: '2026-11-10' }, head);
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.details.fieldErrors.overdueReason).toEqual([
      'Строк надання відповіді минув 09.11.2026: вкажіть причину прострочення',
    ]);
    const saved = await respond(
      { responseDate: '2026-11-10', overdueReason: 'Замовник не надав план' },
      head,
    );
    expect(saved.status).toBe(201);
    expect(saved.body.overdueReason).toBe('Замовник не надав план');

    const processing = await request(app).get(at('/processing')).set(head.auth);
    expect(
      processing.body.events.find((e: { type: string }) => e.type === 'RESPONSE'),
    ).toMatchObject({ overdueBy: 1, overdueReason: 'Замовник не надав план' });
    expect(await ApplicationChange.countDocuments({ applicationId })).toBeGreaterThan(0);
  });

  it('lets an engineer save in time; the response pauses the TU clock until the documents come', async () => {
    // In time: Wednesday 04.11, day 2; a reason given anyway is not kept.
    const response = await respond(
      { responseDate: '2026-11-04', overdueReason: 'зайве' },
      engineer,
    );
    expect(response.status).toBe(201);
    expect(response.body.overdueReason).toBeNull();

    // The registrar tells the customer, not the engineer (2026-12-27).
    const delivered = await request(app)
      .patch(at(`/responses/${response.body.id}`))
      .set(engineer.auth)
      .send({ version: 1, handedOverAt: '2026-11-05' });
    expect(delivered.status).toBe(403);

    // Paused since: Friday 27.11 would be day 19 without the pause.
    const received = await request(app)
      .patch(at(`/responses/${response.body.id}`))
      .set(engineer.auth)
      .send({ version: 1, ...clarifiedOn('2026-11-20') });
    expect(received.status).toBe(200);
    // 03, 04 + 23–27.11: 7 working days of 10.
    const tu = await prepare({ preparedDate: '2026-11-27' }, engineer);
    expect(tu.status).toBe(201);
    expect(tu.body.overdueReason).toBeNull();
  });

  it('judges the TU by its clock: past it, an engineer cannot change the date to it', async () => {
    // No response: due 16.11; Tuesday 17.11 is day 11.
    const late = await prepare({ preparedDate: '2026-11-17' }, engineer);
    expect(late.status).toBe(409);
    expect(late.body.error.message).toContain('Строк видачі ТУ минув 16.11.2026');

    const tu = await prepare({ preparedDate: '2026-11-16' }, engineer);
    expect(tu.status).toBe(201);
    const moved = await request(app)
      .patch(at(`/technical-conditions/${tu.body.id}`))
      .set(engineer.auth)
      .send({ version: 1, preparedDate: '2026-11-18' });
    expect(moved.status).toBe(409);

    const byHead = await request(app)
      .patch(at(`/technical-conditions/${tu.body.id}`))
      .set(head.auth)
      .send({ version: 1, preparedDate: '2026-11-18', overdueReason: 'Погодження з ГРМ' });
    expect(byHead.status).toBe(200);
    expect(byHead.body.overdueReason).toBe('Погодження з ГРМ');
    const change = await ApplicationChange.findOne({ applicationId }).sort({ _id: -1 }).lean();
    expect(JSON.stringify(change)).toContain('Погодження з ГРМ');
  });
});
