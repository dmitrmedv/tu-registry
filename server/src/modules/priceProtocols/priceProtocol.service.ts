import {
  formatHryvnias,
  fromKopecks,
  type PriceProtocolDto,
  type SavePriceProtocolData,
  toKopecks,
} from '@tu-registry/shared';
import mongoose, { Types } from 'mongoose';
import type { AuthUser } from '../../types/express';
import { ApiError } from '../../utils/ApiError';
import { inTransaction, isDuplicateKey } from '../../utils/db';
import { fromIsoDate, toIsoDate } from '../../utils/kyivDate';
import { type RequestContext, recordAudit } from '../audit/audit.service';
import { TechnicalConditions } from '../technicalConditions/technicalConditions.model';
import { TuPayment } from '../tuPayments/tuPayment.model';
import { PriceProtocol } from './priceProtocol.model';

type Actor = Pick<AuthUser, 'id'>;
type ItemRecord = { _id: Types.ObjectId; code: string; name: string; priceKopecks: number };
export type PriceProtocolRecord = {
  _id: Types.ObjectId;
  number: string;
  approvedDate: Date;
  items: ItemRecord[];
  version: number;
};

const toDto = (row: PriceProtocolRecord, usedBy: number): PriceProtocolDto => ({
  id: String(row._id),
  number: row.number,
  approvedDate: toIsoDate(row.approvedDate),
  items: row.items.map((item) => ({
    id: String(item._id),
    code: item.code,
    name: item.name,
    price: fromKopecks(item.priceKopecks),
  })),
  usedBy,
  version: row.version,
});

/** How many sets of conditions took their price from each protocol. */
async function usage(ids: Types.ObjectId[]) {
  const rows = await TechnicalConditions.aggregate<{ _id: Types.ObjectId; count: number }>([
    { $match: { 'price.protocolId': mongoose.trusted({ $in: ids }) } },
    { $group: { _id: '$price.protocolId', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), row.count]));
}

/** «№ 20 від 26.05.2025»: how the audit names a protocol. */
export const protocolName = (number: string, approvedDate: string) =>
  `№ ${number} від ${approvedDate.split('-').reverse().join('.')}`;

const notFound = () => ApiError.notFound('Протокол цін не знайдено');
const conflict = () =>
  new ApiError(
    409,
    'VERSION_CONFLICT',
    'Протокол цін щойно змінив інший користувач. Завантажте актуальні дані й повторіть зміни.',
  );
const dateTaken = (date: string) => {
  const [year, month, day] = date.split('-');
  const message = `Протокол, затверджений ${day}.${month}.${year}, уже є`;
  return new ApiError(409, 'CONFLICT', message, {
    formErrors: [],
    fieldErrors: { approvedDate: [message] },
  });
};

/** Every protocol, the latest approved first. */
export async function listPriceProtocols() {
  const rows = await PriceProtocol.find().sort({ approvedDate: -1 }).lean<PriceProtocolRecord[]>();
  const used = await usage(rows.map((row) => row._id));
  return rows.map((row) => toDto(row, used.get(String(row._id)) ?? 0));
}

/** The protocol in force on `date`: the latest approved on or before it; none before the first. */
export function priceProtocolInForce(date: string) {
  return PriceProtocol.findOne({ approvedDate: mongoose.trusted({ $lte: fromIsoDate(date) }) })
    .sort({ approvedDate: -1 })
    .lean<PriceProtocolRecord>();
}

export async function priceProtocolInForceDto(date: string) {
  const row = await priceProtocolInForce(date);
  return row ? toDto(row, 0) : null;
}

/** The rows as saved: a kept row keeps its id, so the sets priced by it still point at it. */
function itemsOf(input: SavePriceProtocolData, current?: PriceProtocolRecord) {
  const known = new Set(current?.items.map((item) => String(item._id)) ?? []);
  return input.items.map((item) => ({
    _id: item.id && known.has(item.id) ? new Types.ObjectId(item.id) : new Types.ObjectId(),
    code: item.code,
    name: item.name,
    priceKopecks: toKopecks(item.price),
  }));
}

const shownItem = (item: Pick<ItemRecord, 'name' | 'priceKopecks'>) =>
  `${item.name} — ${formatHryvnias(fromKopecks(item.priceKopecks))}`;

export async function createPriceProtocol(
  input: SavePriceProtocolData,
  actor: Actor,
  context: RequestContext,
) {
  let created;
  try {
    created = await PriceProtocol.create({
      number: input.number,
      approvedDate: fromIsoDate(input.approvedDate),
      items: itemsOf(input),
      createdBy: actor.id,
    });
  } catch (error) {
    if (isDuplicateKey(error)) throw dateTaken(input.approvedDate);
    throw error;
  }
  await recordAudit(
    {
      action: 'PRICE_PROTOCOL_CREATED',
      actor: actor.id,
      entityType: 'PriceProtocol',
      entityId: created._id,
      details: { name: protocolName(input.number, input.approvedDate), items: input.items.length },
    },
    context,
  );
  return toDto(created.toObject() as unknown as PriceProtocolRecord, 0);
}

/**
 * The number, the date and the rows (added, changed, removed). The sets of conditions priced
 * by it keep the copy they were made with.
 */
export async function updatePriceProtocol(
  id: string,
  input: SavePriceProtocolData,
  actor: Actor,
  context: RequestContext,
) {
  const current = await PriceProtocol.findById(id).lean<PriceProtocolRecord>();
  if (!current) throw notFound();
  if (input.version !== current.version) throw conflict();
  const items = itemsOf(input, current);
  const changes: { field: string; from: string | null; to: string | null }[] = [];
  if (input.number !== current.number) {
    changes.push({ field: 'number', from: current.number, to: input.number });
  }
  const approvedDate = toIsoDate(current.approvedDate);
  if (input.approvedDate !== approvedDate) {
    changes.push({ field: 'approvedDate', from: approvedDate, to: input.approvedDate });
  }
  const before = new Map(current.items.map((item) => [String(item._id), item]));
  for (const item of items) {
    const old = before.get(String(item._id));
    before.delete(String(item._id));
    const from = old ? `${old.code} ${shownItem(old)}` : null;
    const to = `${item.code} ${shownItem(item)}`;
    if (from !== to) changes.push({ field: `item:${item.code}`, from, to });
  }
  for (const old of before.values()) {
    changes.push({ field: `item:${old.code}`, from: `${old.code} ${shownItem(old)}`, to: null });
  }
  const used = await usage([current._id]);
  if (changes.length === 0) return toDto(current, used.get(id) ?? 0);

  let saved;
  try {
    saved = await PriceProtocol.findOneAndUpdate(
      { _id: current._id, version: current.version },
      {
        $set: {
          number: input.number,
          approvedDate: fromIsoDate(input.approvedDate),
          items,
          updatedBy: actor.id,
        },
        $inc: { version: 1 },
      },
      { new: true },
    ).lean<PriceProtocolRecord>();
  } catch (error) {
    if (isDuplicateKey(error)) throw dateTaken(input.approvedDate);
    throw error;
  }
  if (!saved) throw conflict();
  const recalculated = await recalculateUnpaid(saved, actor);
  await recordAudit(
    {
      action: 'PRICE_PROTOCOL_UPDATED',
      actor: actor.id,
      entityType: 'PriceProtocol',
      entityId: current._id,
      details: { name: protocolName(input.number, input.approvedDate), changes, recalculated },
    },
    context,
  );
  return toDto(saved, used.get(id) ?? 0);
}

type TuPriceRow = {
  _id: Types.ObjectId;
  price: {
    protocolId: Types.ObjectId;
    protocolNumber: string;
    protocolDate: Date;
    itemId: Types.ObjectId;
    code: string;
    name: string;
    amountKopecks: number;
  };
};

/**
 * A protocol changed (2026-12-21): the conditions priced by it take its item anew — name and
 * price — unless their payment is made (its date entered); an item removed leaves theirs as it
 * was. The payment entered follows the new price. How many sets changed.
 */
async function recalculateUnpaid(protocol: PriceProtocolRecord, actor: Actor) {
  const rows = await TechnicalConditions.find({ 'price.protocolId': protocol._id })
    .select({ price: 1 })
    .lean<TuPriceRow[]>();
  const updates: {
    id: Types.ObjectId;
    price: TuPriceRow['price'];
    payment: { _id: Types.ObjectId; amountKopecks: number } | null;
  }[] = [];
  for (const row of rows) {
    const item = protocol.items.find((one) => String(one._id) === String(row.price.itemId));
    if (!item) continue;
    const price = {
      ...row.price,
      protocolNumber: protocol.number,
      protocolDate: protocol.approvedDate,
      code: item.code,
      name: item.name,
      amountKopecks: item.priceKopecks,
    };
    if (
      price.protocolNumber === row.price.protocolNumber &&
      price.protocolDate.getTime() === row.price.protocolDate.getTime() &&
      price.code === row.price.code &&
      price.name === row.price.name &&
      price.amountKopecks === row.price.amountKopecks
    ) {
      continue;
    }
    const payment = await TuPayment.findOne({ technicalConditionsId: row._id })
      .select({ paidDate: 1, amountKopecks: 1 })
      .lean<{ _id: Types.ObjectId; paidDate: Date | null; amountKopecks: number }>();
    if (payment?.paidDate) continue;
    updates.push({ id: row._id, price, payment });
  }
  if (updates.length === 0) return 0;
  await inTransaction(async (session) => {
    for (const { id, price, payment } of updates) {
      await TechnicalConditions.updateOne(
        { _id: id },
        { $set: { price, updatedBy: actor.id }, $inc: { version: 1 } },
        { session },
      );
      if (payment && payment.amountKopecks !== price.amountKopecks) {
        await TuPayment.updateOne(
          { _id: payment._id },
          {
            $set: { amountKopecks: price.amountKopecks, updatedBy: actor.id },
            $inc: { version: 1 },
          },
          { session },
        );
      }
    }
  });
  return updates.length;
}

/** One entered by mistake: not once a set of conditions took its price from it. */
export async function deletePriceProtocol(
  id: string,
  version: number,
  actor: Actor,
  context: RequestContext,
) {
  const current = await PriceProtocol.findById(id).lean<PriceProtocolRecord>();
  if (!current) throw notFound();
  if (version !== current.version) throw conflict();
  if (await TechnicalConditions.exists({ 'price.protocolId': current._id })) {
    throw new ApiError(
      409,
      'PRICE_PROTOCOL_USED',
      'За цим протоколом уже визначено вартість технічних умов: його не можна видалити.',
    );
  }
  const { deletedCount } = await PriceProtocol.deleteOne({ _id: current._id, version });
  if (deletedCount === 0) throw conflict();
  await recordAudit(
    {
      action: 'PRICE_PROTOCOL_DELETED',
      actor: actor.id,
      entityType: 'PriceProtocol',
      entityId: current._id,
      details: { name: protocolName(current.number, toIsoDate(current.approvedDate)) },
    },
    context,
  );
}
