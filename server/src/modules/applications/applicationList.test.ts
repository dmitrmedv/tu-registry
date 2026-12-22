import type { ObjectCategory } from '@tu-registry/shared';
import type { Types } from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { signedInUser } from '../../test/auth';
import { useTestDb } from '../../test/db';
import { User } from '../users/user.model';
import { Application } from './application.model';

const app = createApp();
const LIST = '/api/v1/applications';

type Seed = Partial<{
  regYear: number;
  regSeq: number;
  regDate: string;
  customer: string;
  customerRepresentative: string;
  accountNumber: string;
  settlement: string;
  comment: string;
  objectAddress: string;
  objectType: 'DOMESTIC' | 'NON_DOMESTIC';
  objectCategory: ObjectCategory;
  createdBy: Types.ObjectId;
}>;

let auth: { Authorization: string };
let me: Types.ObjectId;
let colleague: Types.ObjectId;

/** Inserts applications directly: this suite is about reading, not registering. */
async function seed(rows: Seed[]) {
  await Application.insertMany(
    rows.map((row, i) => {
      const regDate = row.regDate ?? '2026-03-01';
      return {
        department: 'ODESA',
        regYear: row.regYear ?? Number(regDate.slice(0, 4)),
        regSeq: row.regSeq ?? i + 1,
        regDate: new Date(`${regDate}T00:00:00Z`),
        customer: row.customer ?? `Замовник ${i + 1}`,
        customerRepresentative: row.customerRepresentative ?? null,
        accountNumber: row.accountNumber ?? null,
        settlement: row.settlement ?? 'м. Одеса',
        comment: row.comment ?? null,
        phone: '+380671234567',
        objectAddress: row.objectAddress ?? `вул. Тестова, ${i + 1}`,
        objectType: row.objectType ?? 'DOMESTIC',
        objectCategory: row.objectCategory ?? 'RESIDENTIAL_HOUSE',
        registrationMode: 'AUTO',
        createdBy: row.createdBy ?? me,
      };
    }),
  );
}

async function list(query: Record<string, string | number> = {}) {
  return request(app).get(LIST).query(query).set(auth);
}

const numbers = (res: { body: { data: { regNumber: string }[] } }) =>
  res.body.data.map((row) => row.regNumber);

describe('applications registry list', () => {
  useTestDb();

  beforeEach(async () => {
    const session = await signedInUser(app, { login: 'me.user' });
    auth = { Authorization: `Bearer ${session.accessToken}` };
    me = session.user._id;
    colleague = (
      await User.create({
        login: 'colleague',
        fullName: 'Колега Іванівна',
        passwordHash: 'x',
        department: 'ODESA',
      })
    )._id;
  });

  it('requires authentication', async () => {
    expect((await request(app).get(LIST)).status).toBe(401);
  });

  it('returns rows without contact details, with the author name and page meta', async () => {
    await seed([{ customer: 'ТОВ «Альфа»', createdBy: colleague }]);

    const res = await list();

    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
    expect(res.body.data[0]).toMatchObject({
      regNumber: '1т/26-8',
      regDate: '2026-03-01',
      customer: 'ТОВ «Альфа»',
      customerRepresentative: null,
      createdBy: { id: String(colleague), fullName: 'Колега Іванівна' },
    });
    expect(res.body.data[0]).not.toHaveProperty('phone');
    expect(res.body.data[0]).not.toHaveProperty('email');
  });

  describe('sorting', () => {
    beforeEach(async () => {
      await seed([
        { regSeq: 9, regDate: '2026-03-05' },
        { regSeq: 10, regDate: '2026-03-05' },
        { regSeq: 2, regDate: '2026-01-10' },
        { regSeq: 30, regYear: 2025, regDate: '2025-12-30' },
      ]);
    });

    it.each([
      [undefined, ['10т/26-8', '9т/26-8', '2т/26-8', '30т/25-8']],
      ['regDate', ['30т/25-8', '2т/26-8', '9т/26-8', '10т/26-8']],
      ['-regNumber', ['10т/26-8', '9т/26-8', '2т/26-8', '30т/25-8']],
      ['regNumber', ['30т/25-8', '2т/26-8', '9т/26-8', '10т/26-8']],
    ])('sort=%s', async (sort, expected) => {
      const res = await list(sort ? { sort } : {});
      expect(numbers(res)).toEqual(expected);
    });
  });

  describe('single search box (q)', () => {
    it('looks in the customer, representative, settlement, address and comment', async () => {
      await seed([
        { customer: 'ТОВ «Сонце»' },
        { customerRepresentative: 'Сонцев Петро' },
        { settlement: 'с. Сонячне' },
        { objectAddress: 'вул. Сонячна, 1' },
        { comment: 'Подав СОНЦЕВ особисто' },
        { customer: 'ФОП Іванов' },
      ]);

      const res = await list({ q: 'сон', sort: 'regNumber' });

      expect(numbers(res)).toEqual(['1т/26-8', '2т/26-8', '3т/26-8', '4т/26-8', '5т/26-8']);
    });

    it('finds a number and the same digits in the text, either way', async () => {
      await seed([
        { regSeq: 15 },
        { regSeq: 3, objectAddress: 'вул. Шевченка, 15' },
        { regSeq: 4 },
        { regSeq: 15, regYear: 2025, regDate: '2025-02-01' },
      ]);

      expect(numbers(await list({ q: '15', sort: 'regNumber' }))).toEqual([
        '15т/25-8',
        '3т/26-8',
        '15т/26-8',
      ]);
      expect(numbers(await list({ q: ' 15т/26-8 ' }))).toEqual(['15т/26-8']);
      expect(numbers(await list({ q: '15т/26' }))).toEqual(['15т/26-8']);
      // A number of a department that does not exist finds nothing.
      expect((await list({ q: '15т/26-99' })).body.meta.total).toBe(0);
    });

    it('finds a personal account or a contract number, and sorts by it', async () => {
      await seed([
        { accountNumber: '0412345678' },
        { accountNumber: '125/24-Р', objectType: 'NON_DOMESTIC' },
        {},
      ]);

      const found = await list({ q: '12345' });
      expect(numbers(found)).toEqual(['1т/26-8']);
      expect(found.body.data[0].accountNumber).toBe('0412345678');
      expect(numbers(await list({ q: '24-р' }))).toEqual(['2т/26-8']);
      expect(numbers(await list({ sort: '-accountNumber' })).slice(0, 2)).toEqual([
        '2т/26-8',
        '1т/26-8',
      ]);
    });

    it('treats regex characters literally', async () => {
      await seed([{ customer: 'ТОВ (Альфа)' }, { customer: 'ТОВ Альфа' }]);

      expect((await list({ q: '(Альфа)' })).body.meta.total).toBe(1);
      expect((await list({ q: '.*' })).body.meta.total).toBe(0);
    });

    it('narrows the other filters instead of widening them', async () => {
      await seed([
        { customer: 'ТОВ Сонце', objectType: 'DOMESTIC' },
        { customer: 'ТОВ Сонце', objectType: 'NON_DOMESTIC' },
        { customer: 'ТОВ Місяць', objectType: 'NON_DOMESTIC' },
      ]);

      expect((await list({ q: 'сонце', objectType: 'NON_DOMESTIC' })).body.meta.total).toBe(1);
      // The per-field searches of earlier versions are gone: such a parameter changes nothing.
      expect((await list({ customer: 'Місяць' })).body.meta.total).toBe(3);
      // And works with a computed-key sort, which filters in an aggregation.
      expect((await list({ q: 'сонце', sort: 'objectType' })).body.meta.total).toBe(2);
    });
  });

  describe('filters', () => {
    it('by object type and by author', async () => {
      await seed([
        { objectType: 'DOMESTIC' },
        { objectType: 'NON_DOMESTIC', createdBy: colleague },
        { objectType: 'NON_DOMESTIC' },
      ]);

      expect((await list({ objectType: 'NON_DOMESTIC' })).body.meta.total).toBe(2);
      expect((await list({ createdBy: String(colleague) })).body.meta.total).toBe(1);
      expect(
        (await list({ createdBy: String(me), objectType: 'NON_DOMESTIC' })).body.meta.total,
      ).toBe(1);
    });

    it('by period, both ends inclusive', async () => {
      await seed([
        { regDate: '2026-02-28' },
        { regDate: '2026-03-01' },
        { regDate: '2026-03-31' },
        { regDate: '2026-04-01' },
      ]);

      const res = await list({ dateFrom: '2026-03-01', dateTo: '2026-03-31', sort: 'regDate' });

      expect(res.body.data.map((r: { regDate: string }) => r.regDate)).toEqual([
        '2026-03-01',
        '2026-03-31',
      ]);
      expect((await list({ dateFrom: '2026-04-01' })).body.meta.total).toBe(1);
      expect((await list({ dateTo: '2026-02-28' })).body.meta.total).toBe(1);
    });

    it('by the header filters: connection type, gas flow, TU and response dates', async () => {
      await seed([{}, {}, {}, {}]);
      const summary = (regSeq: number, processing: Record<string, unknown>) =>
        Application.updateOne({ regSeq }, { $set: { processing } });
      await summary(1, {
        stage: 'TU_PREPARED',
        connectionType: 'STANDARD',
        gasFlow: 2.5,
        tuDate: new Date('2026-03-10T00:00:00Z'),
        lastResponseDate: new Date('2026-03-02T00:00:00Z'),
      });
      await summary(2, {
        stage: 'TU_PREPARED',
        connectionType: 'NON_STANDARD',
        gasFlow: 16,
        tuDate: new Date('2026-04-01T00:00:00Z'),
      });
      await summary(3, { stage: 'RESPONDED', lastResponseDate: new Date('2026-04-05T00:00:00Z') });
      // №4: nothing yet — every range leaves it out.
      const seqs = async (query: Record<string, string>) =>
        numbers(await list({ ...query, sort: 'regNumber' })).map((n) => Number.parseInt(n));

      expect(await seqs({ connectionType: 'NON_STANDARD' })).toEqual([2]);
      expect(await seqs({ gasFlowFrom: '2,5', gasFlowTo: '10' })).toEqual([1]);
      expect(await seqs({ gasFlowFrom: '0' })).toEqual([1, 2]);
      expect(await seqs({ tuDateFrom: '2026-03-10', tuDateTo: '2026-03-31' })).toEqual([1]);
      expect(await seqs({ tuDateTo: '2026-04-01' })).toEqual([1, 2]);
      expect(await seqs({ responseDateFrom: '2026-04-01' })).toEqual([3]);
      expect(await seqs({ connectionType: 'STANDARD', responseDateTo: '2026-03-02' })).toEqual([1]);
    });
  });

  it('pages through results', async () => {
    await seed(Array.from({ length: 25 }, (_, i) => ({ regSeq: i + 1 })));

    const first = await list({ limit: 10, sort: 'regNumber' });
    const last = await list({ limit: 10, page: 3, sort: 'regNumber' });

    expect(first.body.meta).toEqual({ page: 1, limit: 10, total: 25, totalPages: 3 });
    expect(numbers(first)[0]).toBe('1т/26-8');
    expect(numbers(last)).toEqual(['21т/26-8', '22т/26-8', '23т/26-8', '24т/26-8', '25т/26-8']);
  });

  it.each([
    { page: 0 },
    { limit: 1000 },
    { sort: 'phone' },
    { q: 'я'.repeat(201) },
    { createdBy: 'x' },
    { dateFrom: '2026-03-10', dateTo: '2026-03-01' },
    { connectionType: 'SIMPLE' },
    { gasFlowFrom: '10', gasFlowTo: '2' },
    { tuDateFrom: '2026-03-10', tuDateTo: '2026-03-01' },
  ])('rejects invalid query %j', async (query) => {
    const res = await list(query as unknown as Record<string, string | number>);
    expect(res.status).toBe(400);
  });
});

describe('GET /users/options', () => {
  useTestDb();

  it('lists names for any signed-in user, including deactivated ones', async () => {
    const { accessToken } = await signedInUser(app, { login: 'regular' });
    await User.create({
      login: 'gone',
      fullName: 'Архівний Працівник',
      passwordHash: 'x',
      department: 'ODESA',
      isActive: false,
    });

    const res = await request(app)
      .get('/api/v1/users/options')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fullName: 'Архівний Працівник', isActive: false }),
      ]),
    );
    expect(JSON.stringify(res.body)).not.toMatch(/login|passwordHash|role/);
  });
});
