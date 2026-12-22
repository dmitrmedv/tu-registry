import { ADDRESS_MAX } from '@tu-registry/shared';
import { Types } from 'mongoose';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app';
import {
  APPLICATIONS,
  type ApiSession,
  applicationFields,
  registerApplication,
  signedInWithAuth,
} from '../../test/applications';
import { useTestDb } from '../../test/db';
import { clock } from '../../utils/clock';
import { allModels } from '../../models';
import {
  areaTypeOf,
  backfillAreaType,
  backfillSettlement,
  moveCadastralNumberIntoAddress,
  splitSettlement,
} from './application.migration';
import { Application } from './application.model';
import { buildListFilter, listSort } from './application.query';
import { ApplicationChange } from './applicationChange.model';

const app = createApp();

describe('settlement, area type and the registry search and sort', () => {
  useTestDb();

  let user: ApiSession;
  beforeEach(async () => {
    user = await signedInWithAuth(app, { login: 'olena' });
  });

  const list = (query: Record<string, string>) =>
    request(app).get(APPLICATIONS).query(query).set(user.auth);
  const customers = async (query: Record<string, string>) =>
    ((await list(query)).body.data as { customer: string }[]).map((row) => row.customer);
  const register = (overrides: Record<string, unknown>) =>
    registerApplication(app, user, { ...applicationFields, ...overrides });

  it('stores the settlement and the area type and returns them everywhere', async () => {
    const created = await register({ settlement: 'с. Гора', areaType: 'RURAL' });

    expect(created).toMatchObject({ settlement: 'с. Гора', areaType: 'RURAL' });
    expect((await list({})).body.data[0]).toMatchObject({
      settlement: 'с. Гора',
      areaType: 'RURAL',
      submissionMethod: 'IN_PERSON',
    });
  });

  it('requires the area type, not the settlement (no longer asked for, 2026-11-28)', async () => {
    const { settlement: _s, areaType: _a, ...without } = applicationFields;
    const res = await request(app).post(APPLICATIONS).set(user.auth).send(without);
    expect(Object.keys(res.body.error.details.fieldErrors)).toEqual(['areaType']);

    const { settlement: _settlement, ...noSettlement } = applicationFields;
    const created = await registerApplication(app, user, {
      ...noSettlement,
      objectAddress: 'с. Гора, вул. Садова, 2',
    });
    expect(created).toMatchObject({ settlement: null, objectAddress: 'с. Гора, вул. Садова, 2' });
    // Stored as null, so the settlement-splitting migration leaves it alone.
    const stored = await Application.findById(created.id).lean();
    expect(stored).toHaveProperty('settlement', null);
  });

  it('an edit may clear the settlement into the address', async () => {
    const created = await register({ settlement: 'с. Гора', objectAddress: 'вул. Садова, 2' });
    const res = await request(app)
      .patch(`${APPLICATIONS}/${created.id}`)
      .set(user.auth)
      .send({ settlement: '', objectAddress: 'с. Гора, вул. Садова, 2', version: created.version });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ settlement: null, objectAddress: 'с. Гора, вул. Садова, 2' });
    const stored = await Application.findById(created.id).lean();
    expect(stored).toHaveProperty('settlement', null);
  });

  it('finds settlement, address, representative and comment by the search box; filters by area', async () => {
    await register({
      customer: 'А',
      settlement: 'м. Бровари',
      objectAddress: 'вул. Садова, 3',
      customerRepresentative: 'Петренко Іван',
      comment: 'Довідка буде пізніше',
    });
    await register({
      customer: 'Б',
      settlement: 'с. Гора',
      areaType: 'RURAL',
      submissionMethod: 'IN_PERSON',
      customerRepresentative: 'Коваль Олена',
    });

    expect(await customers({ q: 'бровар' })).toEqual(['А']);
    expect(await customers({ q: 'садова' })).toEqual(['А']);
    expect(await customers({ q: 'петренко' })).toEqual(['А']);
    expect(await customers({ q: 'довідка' })).toEqual(['А']);
    expect(await customers({ areaType: 'RURAL' })).toEqual(['Б']);
    expect(await customers({ q: 'довідка', areaType: 'RURAL' })).toEqual([]);
  });

  it('records area changes in the history', async () => {
    const created = await register({});

    await request(app)
      .patch(`${APPLICATIONS}/${created.id}`)
      .set(user.auth)
      .send({ areaType: 'RURAL', version: 1 });

    const change = await ApplicationChange.findOne({ action: 'UPDATED' }).lean();
    expect(change!.changes).toEqual([{ field: 'areaType', oldValue: 'URBAN', newValue: 'RURAL' }]);
  });

  it('requires the submission method; filters, sorts and records its change (2026-12-17)', async () => {
    const { submissionMethod: _m, ...without } = applicationFields;
    const refused = await request(app).post(APPLICATIONS).set(user.auth).send(without);
    expect(refused.body.error.details.fieldErrors).toEqual({
      submissionMethod: ['Оберіть спосіб надання заяви'],
    });

    const personal = await register({ customer: 'А' });
    await register({ customer: 'Б', submissionMethod: 'SERVICE' });
    expect((await Application.findById(personal.id).lean())!.submissionMethod).toBe('IN_PERSON');
    expect(await customers({ submissionMethod: 'SERVICE' })).toEqual(['Б']);
    // By the name: «Особисто» before «Через сервіс».
    expect(await customers({ sort: 'submissionMethod' })).toEqual(['А', 'Б']);
    expect(await customers({ sort: '-submissionMethod' })).toEqual(['Б', 'А']);

    // An older record has none until edited; the change is in the history.
    await Application.updateOne({ _id: personal.id }, { $unset: { submissionMethod: 1 } });
    expect((await list({ submissionMethod: 'IN_PERSON' })).body.data).toEqual([]);
    await request(app)
      .patch(`${APPLICATIONS}/${personal.id}`)
      .set(user.auth)
      .send({ submissionMethod: 'SERVICE', version: 1 });
    const change = await ApplicationChange.findOne({ action: 'UPDATED' }).lean();
    expect(change!.changes).toEqual([
      { field: 'submissionMethod', oldValue: null, newValue: 'SERVICE' },
    ]);
  });

  describe('sorting', () => {
    it('sorts text in Ukrainian alphabetical order, with the number breaking ties', async () => {
      // Є, І, Ї, Ґ come before А in plain code-point order; the Ukrainian alphabet differs.
      for (const customer of ['Їжак', 'Ґудзик', 'Євро', 'Іванов', 'Гарбуз', 'Еко', 'Гарбуз']) {
        await register({ customer });
      }

      expect(await customers({ sort: 'customer' })).toEqual([
        'Гарбуз',
        'Гарбуз',
        'Ґудзик',
        'Еко',
        'Євро',
        'Іванов',
        'Їжак',
      ]);
      const desc = (await list({ sort: '-customer' })).body.data as { regSeq: number }[];
      // Equal names: the higher number first, like everything else in a descending sort.
      expect(desc.slice(-2).map((row) => row.regSeq)).toEqual([7, 5]);
    });

    it('sorts type, category and area by their names, not their codes', async () => {
      await register({ customer: 'квартира', objectCategory: 'APARTMENT' });
      await register({ customer: 'біогаз', objectCategory: 'BIOGAS_PRODUCER' });
      await register({ customer: 'інше', objectCategory: 'OTHER', objectCategoryOther: 'Я' });
      await register({ customer: 'сільська', areaType: 'RURAL', objectType: 'NON_DOMESTIC' });

      expect(await customers({ sort: 'objectCategory', limit: '10' })).toEqual([
        'біогаз', // Виробник біогазу
        'сільська', // Житловий будинок
        'інше', // Інше (whatever the wording)
        'квартира', // Квартира
      ]);
      // Міська < Сільська; Непобутовий < Побутовий.
      expect((await customers({ sort: '-areaType' }))[0]).toBe('сільська');
      expect((await customers({ sort: 'objectType' }))[0]).toBe('сільська');
    });

    it('sorts by the name of who registered, and keeps paging consistent', async () => {
      const colleague = await signedInWithAuth(app, { login: 'andriy' });
      await colleague.user.updateOne({ fullName: 'Андрій Бойко' });
      await user.user.updateOne({ fullName: 'Ярослав Ткач' });
      await register({ customer: 'від Ярослава' });
      await registerApplication(app, colleague, { ...applicationFields, customer: 'від Андрія' });
      await register({ customer: 'ще від Ярослава' });

      expect(await customers({ sort: 'createdBy' })).toEqual([
        'від Андрія',
        'від Ярослава',
        'ще від Ярослава',
      ]);
      const secondPage = await list({ sort: 'createdBy', page: '2', limit: '10' });
      expect(secondPage.body).toMatchObject({ data: [], meta: { total: 3 } });
    });

    it('uses an index for every text and date sort instead of sorting in memory', async () => {
      await Promise.all(allModels.map((model) => model.syncIndexes()));
      // An admin's "all departments" view, and a user's (always one department); with and
      // without the search box, whose substring match cannot use an index itself.
      for (const [department, q] of [
        [undefined, undefined],
        ['ODESA', undefined],
        [undefined, '15'],
        ['ODESA', '15'],
      ] as const) {
        const filter = buildListFilter({ page: 1, limit: 20, sort: 'customer', department, q });
        for (const field of [
          'regNumber',
          'regDate',
          'customer',
          'settlement',
          'objectAddress',
          'customerRepresentative',
          'lastResponseDate',
          'tuDate',
        ]) {
          for (const sort of [field, `-${field}`] as const) {
            const plan = listSort(sort as 'customer');
            if (plan.kind !== 'indexed') throw new Error(`${sort} is expected to use an index`);
            const query = Application.find(filter).sort(plan.sort);
            if (plan.collation) query.collation(plan.collation);
            // The plan MongoDB picked; rejected alternatives may well contain a SORT stage.
            const explained = JSON.stringify(
              (
                (await query.explain('queryPlanner')) as unknown as {
                  queryPlanner: { winningPlan: unknown };
                }
              ).queryPlanner.winningPlan,
            );
            expect(explained, `${sort} ${department} ${q}`).toContain('IXSCAN');
            expect(explained, `${sort} ${department} ${q}`).not.toContain('"stage":"SORT"');
          }
        }
      }
    });
  });

  describe('records from before stage 12', () => {
    it.each([
      ['м. Київ', 'URBAN'],
      ['смт Гостомель', 'URBAN'],
      ['с. Гора', 'RURAL'],
      ['сел. Козин', 'RURAL'],
      ['с-ще Слобожанське', 'RURAL'],
      ['селище Ворзель', 'RURAL'],
      ['Київ', null],
    ])('%s → %s', (settlement, areaType) => {
      expect(areaTypeOf(settlement)).toBe(areaType);
    });

    async function insertLegacy(fields: Record<string, unknown>) {
      const { insertedId } = await Application.collection.insertOne({
        regYear: 2025,
        regSeq: Math.floor(Math.random() * 1e6) + 1,
        regDate: new Date('2025-05-01T00:00:00Z'),
        customer: 'ТОВ «Старе»',
        phone: '+380671234567',
        objectType: 'DOMESTIC',
        objectCategory: 'OTHER',
        registrationMode: 'MANUAL',
        status: 'ACTIVE',
        createdBy: new Types.ObjectId(user.user.id),
        version: 1,
        ...fields,
      });
      return insertedId;
    }

    it('moves cadastral numbers into the address once; a too long address is left alone', async () => {
      const short = await insertLegacy({
        objectAddress: 'вул. Шевченка, 1',
        cadastralNumber: '3220481301:01:007:0012',
      });
      const long = await insertLegacy({
        objectAddress: 'а'.repeat(ADDRESS_MAX - 20),
        cadastralNumber: '3220481301:01:007:0013',
      });

      expect(await moveCadastralNumberIntoAddress()).toEqual({ moved: 1, skipped: [String(long)] });
      expect(await moveCadastralNumberIntoAddress()).toEqual({ moved: 0, skipped: [String(long)] });

      const moved = await Application.collection.findOne({ _id: short });
      expect(moved).toMatchObject({
        objectAddress: 'вул. Шевченка, 1; кад. № 3220481301:01:007:0012',
      });
      expect(moved).not.toHaveProperty('cadastralNumber');
      expect(await Application.collection.findOne({ _id: long })).toHaveProperty('cadastralNumber');
    });

    it('derives the area type from the settlement once, after the settlement is split', async () => {
      const village = await insertLegacy({ objectAddress: 'с. Гора, вул. Лісова, 2' });
      const unclear = await insertLegacy({ objectAddress: 'Броварський р-н, вул. Лісова, 2' });
      const current = await register({ settlement: 'с. Гора', areaType: 'URBAN' });

      await backfillSettlement();
      expect(await backfillAreaType()).toBe(1);
      expect(await backfillAreaType()).toBe(0);

      expect(await Application.collection.findOne({ _id: village })).toMatchObject({
        settlement: 'с. Гора',
        areaType: 'RURAL',
      });
      expect(await Application.collection.findOne({ _id: unclear })).not.toHaveProperty('areaType');
      // Set by a person: never overwritten.
      expect((await Application.findById(current.id).lean())!.areaType).toBe('URBAN');
    });

    it.each([
      ['м. Київ, вул. Шевченка, 1', 'м. Київ', 'вул. Шевченка, 1'],
      ['  сел. Козин ,  пров. Тихий, 4 ', 'сел. Козин', 'пров. Тихий, 4'],
    ])('still splits the settlement out of %j', (address, settlement, objectAddress) => {
      expect(splitSettlement(address)).toEqual({ settlement, objectAddress });
    });
  });
});

describe('a long address (2026-12-05)', () => {
  useTestDb();
  // A working day: the documents' dates must be.
  beforeEach(() => {
    vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-11-20T09:00:00Z'));
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is registered past 500 characters and goes into the TU and the contract whole', async () => {
    const owner = await signedInWithAuth(app, { login: 'longaddress' });
    const admin = await signedInWithAuth(app, { login: 'boss', role: 'ADMIN' });
    const address = `вул. Прикладна, 1; ${'кад. № 3220481301:01:007:0012; '.repeat(40)}`.trim();
    expect(address.length).toBeGreaterThan(1000);
    const { id } = await registerApplication(app, owner, {
      ...applicationFields,
      objectAddress: address,
    });
    const saved = await request(app).get(`${APPLICATIONS}/${id}`).set(owner.auth);
    expect(saved.body.objectAddress).toBe(address);

    // The TU take the application's address when none is sent, and the contract the TU's.
    const engineer = await request(app)
      .post('/api/v1/engineers')
      .set(admin.auth)
      .send({ fullName: 'Бойко Андрій', department: 'ODESA' });
    const tu = await request(app)
      .post(`${APPLICATIONS}/${id}/technical-conditions`)
      .set(owner.auth)
      .send({
        tuNumber: '32',
        objectName: 'Житловий будинок',
        functionalPurpose: 'Опалення, гаряче водопостачання, приготування їжі',
        capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
        objectConnectionPoint: 'Вузол обліку на фасаді будинку',
        meteringPoint: 'Лічильник на фасаді будинку',
        preparedDate: saved.body.regDate,
        engineer: engineer.body.id,
        gasFlow: '2,5',
        connectionType: 'STANDARD',
        gasPressure: 'LOW',
        connectionPoint: 'UNDERGROUND',
      });
    expect(tu.status, JSON.stringify(tu.body)).toBe(201);
    expect(tu.body.address).toContain(address);
    const contract = await request(app)
      .post(`${APPLICATIONS}/${id}/contracts`)
      .set(owner.auth)
      .send({
        contractNumber: '1',
        contractDate: saved.body.regDate,
        department: 'ODESA',
        customer: 'Франко Іван Якович',
        address: tu.body.address,
      });
    expect(contract.status, JSON.stringify(contract.body)).toBe(201);
    expect(contract.body.address).toBe(tu.body.address);
  });
});
