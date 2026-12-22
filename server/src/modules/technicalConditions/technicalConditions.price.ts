import { formatHryvnias, fromKopecks, PRICE_ITEM_REF, type TuPriceDto } from '@tu-registry/shared';
import type { Types } from 'mongoose';
import { fieldError } from '../documents/document.rules';
import { kyivToday, toIsoDate } from '../../utils/kyivDate';
import { priceProtocolInForce } from '../priceProtocols/priceProtocol.service';

/** The service of the price protocol and its price kept in a set of conditions (2026-12-21). */
export type TuPriceRecord = {
  protocolId: Types.ObjectId;
  protocolNumber: string;
  protocolDate: Date;
  itemId: Types.ObjectId;
  code: string;
  name: string;
  amountKopecks: number;
};

export const tuPriceDto = (price: TuPriceRecord | null | undefined): TuPriceDto | null =>
  price
    ? {
        protocolId: String(price.protocolId),
        protocolNumber: price.protocolNumber,
        protocolDate: toIsoDate(price.protocolDate),
        itemId: String(price.itemId),
        code: price.code,
        name: price.name,
        amount: fromKopecks(price.amountKopecks),
      }
    : null;

/** «1.2 Приєднання житлового будинку… — 2 732,64 грн»: in the history of changes. */
export const shownPrice = (price: TuPriceRecord | null | undefined) =>
  price
    ? `${price.code} ${price.name} — ${formatHryvnias(fromKopecks(price.amountKopecks))}`
    : null;

/** The same service at the same price of the same protocol. */
export const samePrice = (a: TuPriceRecord | null | undefined, b: TuPriceRecord | null) =>
  !!a &&
  !!b &&
  String(a.protocolId) === String(b.protocolId) &&
  String(a.itemId) === String(b.itemId) &&
  a.amountKopecks === b.amountKopecks &&
  a.code === b.code &&
  a.name === b.name;

/** The date whose protocol prices a set: its own, not dated yet — today (Kyiv). */
export const priceDateOf = (preparedDate: Date | null | undefined) =>
  preparedDate ? toIsoDate(preparedDate) : kyivToday().iso;

/**
 * The service chosen, «<protocol id>:<row id>» (2026-12-21): it must be of the protocol in force
 * on `date`; its name and price are copied.
 */
export async function priceFromProtocol(ref: string, date: string): Promise<TuPriceRecord> {
  const match = PRICE_ITEM_REF.exec(ref);
  if (!match) throw fieldError('priceItem', 'Оберіть пункт протоколу цін');
  const protocol = await priceProtocolInForce(date);
  if (!protocol) throw fieldError('priceItem', 'На дату ТУ протоколу цін немає');
  if (String(protocol._id) !== match[1]) {
    throw fieldError('priceItem', 'Оберіть пункт протоколу цін, чинного на дату ТУ');
  }
  const item = protocol.items.find((row) => String(row._id) === match[2]);
  if (!item) throw fieldError('priceItem', 'Такого пункту в протоколі цін немає');
  return {
    protocolId: protocol._id,
    protocolNumber: protocol.number,
    protocolDate: protocol.approvedDate,
    itemId: item._id,
    code: item.code,
    name: item.name,
    amountKopecks: item.priceKopecks,
  };
}
