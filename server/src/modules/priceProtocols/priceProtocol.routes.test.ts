import { formatHryvnias } from '@tu-registry/shared';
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
import { Engineer } from '../engineers/engineer.model';

const app = createApp();
const URL = '/api/v1/price-protocols';

const ITEMS = [
  { code: '1.2', name: 'Приєднання житлового будинку', price: '2 732,64' },
  { code: '1.4', name: 'Приєднання земельної ділянки під комерційне використання', price: 5617.42 },
];

/** The price protocol of the technical conditions (2026-12-21). */
describe('price protocols', () => {
  useTestDb();

  let admin: ApiSession;
  let owner: ApiSession;

  beforeEach(async () => {
    vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-11-02T09:00:00Z'));
    admin = await signedInWithAuth(app, { login: 'boss', role: 'ADMIN' });
    owner = await signedInWithAuth(app, { login: 'owner' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const create = (body: Record<string, unknown>, who = admin) =>
    request(app).post(URL).set(who.auth).send(body);
  const inForce = (date: string, who = owner) =>
    request(app).get(`${URL}/in-force`).query({ date }).set(who.auth);

  it('lets an admin keep the protocols; the one in force goes by its approval date', async () => {
    const first = await create({ number: '20', approvedDate: '2025-05-26', items: ITEMS });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body).toMatchObject({
      number: '20',
      approvedDate: '2025-05-26',
      usedBy: 0,
      version: 1,
      items: [
        { id: expect.any(String), code: '1.2', price: 2732.64 },
        { code: '1.4', price: 5617.42 },
      ],
    });
    expect(
      (await create({ number: '20', approvedDate: '2026-01-01', items: ITEMS }, owner)).status,
    ).toBe(403);
    expect((await request(app).get(URL).set(owner.auth)).status).toBe(403);

    // The recount: the same number, another date.
    const second = await create({
      number: '20',
      approvedDate: '2026-10-01',
      items: [{ ...ITEMS[0], price: 3000 }],
    });
    expect(second.status).toBe(201);
    expect((await inForce('2025-05-25')).body).toBeNull();
    expect((await inForce('2026-09-30')).body.id).toBe(first.body.id);
    expect((await inForce('2026-10-01')).body.id).toBe(second.body.id);
    const list = await request(app).get(URL).set(admin.auth);
    expect(list.body.map((row: { approvedDate: string }) => row.approvedDate)).toEqual([
      '2026-10-01',
      '2025-05-26',
    ]);

    // One protocol a date; the codes once.
    const taken = await create({ number: '21', approvedDate: '2026-10-01', items: ITEMS });
    expect(taken.status).toBe(409);
    expect(taken.body.error.details.fieldErrors.approvedDate).toBeDefined();
    const twice = await create({
      number: '21',
      approvedDate: '2026-11-01',
      items: [ITEMS[0], ITEMS[0]],
    });
    expect(twice.status).toBe(400);

    // A change keeps the ids of the rows kept, and goes to the audit.
    const [row] = second.body.items;
    const changed = await request(app)
      .put(`${URL}/${second.body.id}`)
      .set(admin.auth)
      .send({
        version: 1,
        number: '20',
        approvedDate: '2026-10-01',
        items: [{ ...row, price: 3100 }, ITEMS[1]],
      });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect(changed.body.items[0]).toEqual({ ...row, price: 3100 });
    expect(changed.body.version).toBe(2);
    const stale = await request(app)
      .put(`${URL}/${second.body.id}`)
      .set(admin.auth)
      .send({ version: 1, number: '20', approvedDate: '2026-10-01', items: ITEMS });
    expect(stale.status).toBe(409);
    expect(await AuditLog.findOne({ action: 'PRICE_PROTOCOL_UPDATED' }).lean()).toMatchObject({
      entityType: 'PriceProtocol',
      details: {
        name: '№ 20 від 01.10.2026',
        changes: [
          {
            field: 'item:1.2',
            from: `1.2 Приєднання житлового будинку — ${formatHryvnias(3000)}`,
            to: `1.2 Приєднання житлового будинку — ${formatHryvnias(3100)}`,
          },
          { field: 'item:1.4', from: null },
        ],
      },
    });
  });

  describe('in the technical conditions', () => {
    let applicationId: string;
    let protocol: { id: string; items: { id: string }[] };
    const TU = {
      objectName: 'Житловий будинок',
      functionalPurpose: 'Опалення',
      capacityLocation: 'Газопровід низького тиску',
      objectConnectionPoint: 'Вузол обліку на фасаді',
      meteringPoint: 'Лічильник на фасаді',
      gasFlow: 2.5,
      connectionType: 'NON_STANDARD',
      gasPressure: 'LOW',
      connectionPoint: 'ABOVE_GROUND',
    };

    beforeEach(async () => {
      applicationId = (await registerApplication(app, owner)).id;
      const engineer = await Engineer.create({
        fullName: 'Бойко Андрій',
        department: 'ODESA',
        createdBy: admin.user._id,
      });
      Object.assign(TU, { engineer: String(engineer._id) });
      protocol = (await create({ number: '20', approvedDate: '2025-05-26', items: ITEMS })).body;
    });

    const tuUrl = `${APPLICATIONS}/`;
    const addTu = (body: Record<string, unknown>) =>
      request(app)
        .post(`${tuUrl}${applicationId}/technical-conditions`)
        .set(owner.auth)
        .send({ ...TU, ...body });
    const ref = (index: number) => `${protocol.id}:${protocol.items[index]!.id}`;
    // The ВТВ's or an admin's to set, not the registrar's (2026-12-22).
    const setPrice = (tuId: string, version: number, priceItem: string, who = admin) =>
      request(app)
        .put(`${tuUrl}${applicationId}/technical-conditions/${tuId}/price`)
        .set(who.auth)
        .send({ version, priceItem });
    const paymentUrl = (tuId: string) =>
      `${tuUrl}${applicationId}/technical-conditions/${tuId}/payment`;
    const changeProtocol = (version: number, prices: [number, number]) =>
      request(app)
        .put(`${URL}/${protocol.id}`)
        .set(admin.auth)
        .send({
          version,
          number: '20',
          approvedDate: '2025-05-26',
          items: [
            { ...ITEMS[0], id: protocol.items[0]!.id, price: prices[0] },
            { ...ITEMS[1], id: protocol.items[1]!.id, price: prices[1] },
          ],
        });

    it('«Вартість ТУ»: an item of the protocol in force, its price the payment’s sum', async () => {
      const created = await addTu({});
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      expect(created.body.price).toBeNull();
      const tuId = created.body.id as string;

      // The invoice waits for the price.
      const early = await request(app)
        .put(paymentUrl(tuId))
        .set(owner.auth)
        .send({ invoiceNumber: '5', invoiceDate: '2026-11-02', amount: 1 });
      expect(early.status).toBe(409);
      expect(early.body.error.code).toBe('NO_TU_PRICE');

      expect((await setPrice(tuId, 1, ref(0), owner)).status).toBe(403);
      expect(
        await AuditLog.exists({ action: 'ACCESS_DENIED', 'details.required': 'TU_PRICE' }),
      ).toBeTruthy();
      const head = await signedInWithAuth(app, { login: 'head', role: 'VTV_HEAD' });
      const priced = await setPrice(tuId, 1, ref(0), head);
      expect(priced.status, JSON.stringify(priced.body)).toBe(200);
      expect(priced.body.price).toEqual({
        protocolId: protocol.id,
        protocolNumber: '20',
        protocolDate: '2025-05-26',
        itemId: protocol.items[0]!.id,
        code: '1.2',
        name: 'Приєднання житлового будинку',
        amount: 2732.64,
      });
      expect(priced.body.version).toBe(2);

      // The payment's sum is the price, whatever is typed.
      const invoice = await request(app)
        .put(paymentUrl(tuId))
        .set(owner.auth)
        .send({ invoiceNumber: '5', invoiceDate: '2026-11-02', amount: 1 });
      expect(invoice.status, JSON.stringify(invoice.body)).toBe(200);
      expect(invoice.body.payment.amount).toBe(2732.64);

      // Another item: its price, and the payment follows; in the history.
      const changed = await setPrice(tuId, 2, ref(1));
      expect(changed.body.price).toMatchObject({ code: '1.4', amount: 5617.42 });
      expect(changed.body.payment).toMatchObject({ amount: 5617.42, version: 2 });
      const history = await ApplicationChange.findOne({ 'changes.field': 'price' })
        .sort({ _id: -1 })
        .lean();
      expect(history!.changes).toContainEqual({
        field: 'price',
        oldValue: `1.2 Приєднання житлового будинку — ${formatHryvnias(2732.64)}`,
        newValue: `1.4 Приєднання земельної ділянки під комерційне використання — ${formatHryvnias(5617.42)}`,
      });

      // The protocol changed: unpaid conditions are recounted, with their payment.
      expect((await changeProtocol(1, [2800, 5800])).status).toBe(200);
      let tu = (
        await request(app).get(`${tuUrl}${applicationId}/technical-conditions`).set(owner.auth)
      ).body[0];
      expect(tu.price).toMatchObject({ code: '1.4', amount: 5800 });
      expect(tu.payment.amount).toBe(5800);
      expect(await AuditLog.findOne({ action: 'PRICE_PROTOCOL_UPDATED' }).lean()).toMatchObject({
        details: { recalculated: 1 },
      });

      // Paid (the sum and date entered): the price stays, and is not changed by hand either.
      const paid = await request(app).put(paymentUrl(tuId)).set(owner.auth).send({
        version: tu.payment.version,
        invoiceNumber: '5',
        invoiceDate: '2026-11-02',
        amount: 5800,
        paidDate: '2026-11-02',
        paidAmount: 5800,
      });
      expect(paid.status, JSON.stringify(paid.body)).toBe(200);
      expect((await changeProtocol(2, [3000, 6000])).status).toBe(200);
      tu = (await request(app).get(`${tuUrl}${applicationId}/technical-conditions`).set(owner.auth))
        .body[0];
      expect(tu.price.amount).toBe(5800);
      expect(tu.payment.amount).toBe(5800);
      const locked = await setPrice(tuId, tu.version, ref(0));
      expect(locked.status).toBe(409);
      expect(locked.body.error.code).toBe('TU_PAID');

      // A protocol that priced conditions is not deleted.
      const removed = await request(app)
        .delete(`${URL}/${protocol.id}`)
        .query({ version: 3 })
        .set(admin.auth);
      expect(removed.status).toBe(409);
      expect(removed.body.error.code).toBe('PRICE_PROTOCOL_USED');
    });

    it('refuses an item of another protocol, and a standard connection', async () => {
      const tuId = (await addTu({})).body.id as string;
      const other = await create({ number: '20', approvedDate: '2026-12-01', items: ITEMS });
      const wrong = await setPrice(tuId, 1, `${other.body.id}:${other.body.items[0].id}`);
      expect(wrong.status).toBe(400);
      expect(wrong.body.error.details.fieldErrors.priceItem).toEqual([
        'Оберіть пункт протоколу цін, чинного на дату ТУ',
      ]);
      const changed = await request(app)
        .patch(`${tuUrl}${applicationId}/technical-conditions/${tuId}`)
        .set(owner.auth)
        .send({ version: 1, connectionType: 'STANDARD' });
      expect(changed.status, JSON.stringify(changed.body)).toBe(200);
      const standard = await setPrice(tuId, 2, ref(0));
      expect(standard.status).toBe(409);
      expect(standard.body.error.code).toBe('STANDARD_CONNECTION');
    });

    it('needs no price while no protocol is in force', async () => {
      const removed = await request(app)
        .delete(`${URL}/${protocol.id}`)
        .query({ version: 1 })
        .set(admin.auth);
      expect(removed.status).toBe(204);
      expect(await AuditLog.exists({ action: 'PRICE_PROTOCOL_DELETED' })).toBeTruthy();
      const tuId = (await addTu({})).body.id as string;
      const invoice = await request(app)
        .put(paymentUrl(tuId))
        .set(owner.auth)
        .send({ invoiceNumber: '5', invoiceDate: '2026-11-02', amount: 1200 });
      expect(invoice.status, JSON.stringify(invoice.body)).toBe(200);
      expect(invoice.body.payment.amount).toBe(1200);
    });
  });
});
