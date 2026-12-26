import type { VtvBoardRowDto } from '@tu-registry/shared';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app';
import {
  APPLICATIONS,
  type ApiSession,
  applicationFields,
  registerApplication,
  signedInWithAuth,
  RESPONSE_REMARKS,
} from '../../test/applications';
import { useTestDb } from '../../test/db';
import { clock } from '../../utils/clock';
import { Engineer } from '../engineers/engineer.model';

const app = createApp();

/** Decision 104, stage 4 (2026-12-19): the trackers, counted on read. */
describe('GET /applications/workload', () => {
  useTestDb();

  let owner: ApiSession;
  let head: ApiSession;
  let engineer: ApiSession;
  let boiko: string;
  const ids: Record<'overdue' | 'paused' | 'soon' | 'prepared', string> = {
    overdue: '',
    paused: '',
    soon: '',
    prepared: '',
  };

  beforeEach(async () => {
    // Registered on Monday 02.11.2026; today Tuesday 17.11.
    const now = vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-11-02T09:00:00Z'));
    owner = await signedInWithAuth(app, { login: 'owner' });
    head = await signedInWithAuth(app, { login: 'head', role: 'VTV_HEAD', department: 'RENI' });
    engineer = await signedInWithAuth(app, { login: 'boiko', role: 'ENGINEER' });
    boiko = String(
      (
        await Engineer.create({
          fullName: 'Бойко Андрій',
          department: 'ODESA',
          userId: engineer.user._id,
          createdBy: head.user._id,
        })
      )._id,
    );
    for (const key of Object.keys(ids) as (keyof typeof ids)[]) {
      ids[key] = (
        await registerApplication(app, owner, { ...applicationFields, customer: key })
      ).id;
    }
    for (const key of ['overdue', 'prepared'] as const) {
      const res = await request(app)
        .put(`${APPLICATIONS}/${ids[key]}/assignment`)
        .set(head.auth)
        .send({ engineerId: boiko, version: 1 });
      expect(res.status).toBe(200);
    }
    now.mockReturnValue(new Date('2026-11-17T09:00:00Z'));
    const respond = async (id: string) =>
      (
        await request(app)
          .post(`${APPLICATIONS}/${id}/responses`)
          .set(head.auth)
          .send({
            outgoingNumber: '1',
            responseDate: '2026-11-04',
            engineer: boiko,
            ...RESPONSE_REMARKS,
          })
      ).body as { id: string };
    await respond(ids.paused);
    const answered = await respond(ids.soon);
    // Documents on Thursday 12.11: 03, 04 + 13, 16, 17 — 5 of 10.
    await request(app)
      .patch(`${APPLICATIONS}/${ids.soon}/responses/${answered.id}`)
      .set(owner.auth)
      .send({ version: 1, documentsReceivedAt: '2026-11-12' })
      .expect(200);
    await request(app)
      .post(`${APPLICATIONS}/${ids.prepared}/technical-conditions`)
      .set(owner.auth)
      .send({
        tuNumber: '32',
        preparedDate: '2026-11-16',
        gasFlow: '2,5',
        connectionType: 'STANDARD',
        gasPressure: 'LOW',
        connectionPoint: 'UNDERGROUND',
        objectName: 'Житловий будинок',
        functionalPurpose: 'Опалення',
        capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
        objectConnectionPoint: 'Вузол обліку на фасаді будинку',
        meteringPoint: 'Лічильник на фасаді будинку',
        engineer: boiko,
      })
      .expect(201);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const workload = (who: ApiSession) => request(app).get(`${APPLICATIONS}/workload`).set(who.auth);

  it('counts for the head of the ВТВ, every department, by engineer, the most urgent first', async () => {
    const res = await workload(head);
    expect(res.status).toBe(200);
    expect(res.body.counts).toEqual({
      inWork: 3,
      unassigned: 2,
      paused: 1,
      overdue: 1,
      dueSoon: 1,
      preparedThisMonth: 1,
    });
    expect(res.body.byEngineer).toEqual([
      {
        engineerId: boiko,
        engineerName: 'Бойко Андрій',
        inWork: 1,
        unassigned: 0,
        paused: 0,
        overdue: 1,
        dueSoon: 0,
        preparedThisMonth: 1,
      },
      {
        engineerId: null,
        engineerName: null,
        inWork: 2,
        unassigned: 2,
        paused: 1,
        overdue: 0,
        dueSoon: 1,
        preparedThisMonth: 0,
      },
    ]);
    // Stage 5: the warning reached — 5 days left; none when overdue or paused.
    expect(
      (
        res.body.items as { customer: string; tu: { remaining: number }; warning: number | null }[]
      ).map((item) => [item.customer, item.tu.remaining, item.warning]),
    ).toEqual([
      ['overdue', -1, null],
      ['soon', 5, 5],
      ['paused', 8, null],
    ]);
  });

  it('shows an engineer only their own; a registrar of another department nothing', async () => {
    const own = await workload(engineer);
    expect(own.body.counts).toMatchObject({ inWork: 1, overdue: 1, preparedThisMonth: 1 });
    expect(own.body.items.map((item: { customer: string }) => item.customer)).toEqual(['overdue']);

    const elsewhere = await signedInWithAuth(app, { login: 'reni', department: 'RENI' });
    expect((await workload(elsewhere)).body.counts.inWork).toBe(0);
    expect((await request(app).get(`${APPLICATIONS}/workload`)).status).toBe(401);
  });

  it('shows TU added without a number «На узгодженні», past the term still overdue (2026-12-20)', async () => {
    const addUnnumbered = (id: string) =>
      request(app)
        .post(`${APPLICATIONS}/${id}/technical-conditions`)
        .set(owner.auth)
        .send({
          gasFlow: '2,5',
          connectionType: 'STANDARD',
          gasPressure: 'LOW',
          connectionPoint: 'UNDERGROUND',
          objectName: 'Житловий будинок',
          functionalPurpose: 'Опалення',
          capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
          objectConnectionPoint: 'Вузол обліку на фасаді будинку',
          meteringPoint: 'Лічильник на фасаді будинку',
          engineer: boiko,
        })
        .expect(201);
    await addUnnumbered(ids.soon);
    await addUnnumbered(ids.overdue);
    const status = async () =>
      Object.fromEntries(
        (
          (await request(app).get(`${APPLICATIONS}/vtv-board`).set(head.auth)).body
            .rows as VtvBoardRowDto[]
        ).map((row) => [row.customer, row.status]),
      );
    expect(await status()).toMatchObject({
      soon: 'AGREEMENT',
      overdue: 'OVERDUE',
      prepared: 'PREPARED',
    });
  });

  it('gives the head of the ВТВ the dashboard: statuses, days left, TU of the year (2026-12-19)', async () => {
    const res = await request(app).get(`${APPLICATIONS}/vtv-board`).set(head.auth);
    expect(res.status).toBe(200);
    expect(res.body.year).toBe(2026);
    // «всього» (2026-12-20): the four applications registered in 2026 in scope.
    expect(res.body.total).toBe(4);
    expect(res.body.counts).toMatchObject({ inWork: 3, unassigned: 2, paused: 1 });
    const byCustomer = Object.fromEntries(
      (res.body.rows as VtvBoardRowDto[]).map((row) => [row.customer, row]),
    );
    expect(Object.keys(byCustomer).sort()).toEqual(['overdue', 'paused', 'prepared', 'soon']);
    // Past the term: «Прострочено», assigned or not (2026-12-19).
    expect(byCustomer.overdue).toMatchObject({
      status: 'OVERDUE',
      assignment: { engineerId: boiko, engineerName: 'Бойко Андрій' },
      // The settlement of fixtures like older records, joined as in the card.
      address: 'м. Київ, вул. Прикладна, 1',
      tuDate: null,
    });
    expect(byCustomer.overdue?.tu?.overdueBy).toBeGreaterThan(0);
    // Paused, though nobody is assigned: the customer's documents are awaited.
    expect(byCustomer.paused).toMatchObject({ status: 'CLARIFICATION', assignment: null });
    expect(byCustomer.soon).toMatchObject({ status: 'UNASSIGNED', tu: { remaining: 5 } });
    expect(byCustomer.prepared).toMatchObject({
      status: 'PREPARED',
      // In how many working days of 10 the TU came (2026-12-19).
      tu: { used: 10, norm: 10, overdueBy: 0, done: true },
      tuDate: '2026-11-16',
    });

    // Another year: the TU prepared then only; the ones in work stay.
    const before = await request(app).get(`${APPLICATIONS}/vtv-board?year=2025`).set(head.auth);
    expect(before.body.rows.map((row: { customer: string }) => row.customer).sort()).toEqual([
      'overdue',
      'paused',
      'soon',
    ]);

    expect((await request(app).get(`${APPLICATIONS}/vtv-board`).set(owner.auth)).status).toBe(403);
    // An engineer: their own only, the prepared TU too (2026-12-19).
    const own = await request(app).get(`${APPLICATIONS}/vtv-board`).set(engineer.auth);
    expect(own.status).toBe(200);
    expect(own.body.rows.map((row: { customer: string }) => row.customer).sort()).toEqual([
      'overdue',
      'prepared',
    ]);
  });
});
