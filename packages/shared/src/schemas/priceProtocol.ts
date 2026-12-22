import { z } from 'zod';
import { amountField } from '../money';

/**
 * The price protocol (agreed 2026-12-21): the cost of the technical conditions, entered by an
 * admin. Prices are recounted under the same number (usually «20») with a new approval date, so
 * each recount is a protocol of its own and the old ones stay: a set of conditions takes the
 * protocol in force on its date — the latest approved on or before it — and keeps a copy of the
 * work and its price, so later changes of the protocols change no conditions entered.
 */
export const PRICE_PROTOCOL_NUMBER_MAX = 20;
export const PRICE_ITEM_CODE_MAX = 20;
export const PRICE_ITEM_NAME_MAX = 1000;
export const PRICE_ITEMS_MAX = 100;

const objectId = /^[a-f\d]{24}$/i;
const versionField = z.number('Відсутня версія документа').int().min(1);

const priceItemSchema = z
  .object({
    /** The row kept from the protocol changed; a new row has none. */
    id: z.string().regex(objectId, 'Невідомий рядок протоколу').optional(),
    code: z
      .string('Вкажіть №')
      .trim()
      .min(1, 'Вкажіть №')
      .max(PRICE_ITEM_CODE_MAX, `№: не більше ${PRICE_ITEM_CODE_MAX} символів`),
    name: z
      .string('Вкажіть найменування послуги')
      .trim()
      .min(1, 'Вкажіть найменування послуги')
      .max(PRICE_ITEM_NAME_MAX, `Найменування: не більше ${PRICE_ITEM_NAME_MAX} символів`),
    /** With VAT, hryvnias. */
    price: amountField,
  })
  .strict();

export const savePriceProtocolSchema = z
  .object({
    /** Without it the protocol is added, with it the one seen is changed. */
    version: versionField.optional(),
    number: z
      .string('Вкажіть номер протоколу')
      .trim()
      .min(1, 'Вкажіть номер протоколу')
      .max(PRICE_PROTOCOL_NUMBER_MAX, `Номер: не більше ${PRICE_PROTOCOL_NUMBER_MAX} символів`),
    /** The date it was approved: in force from it on. */
    approvedDate: z.iso.date('Вкажіть дату затвердження'),
    items: z
      .array(priceItemSchema)
      .min(1, 'Додайте хоча б одну послугу')
      .max(PRICE_ITEMS_MAX, `Не більше ${PRICE_ITEMS_MAX} послуг`),
  })
  .strict()
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    data.items.forEach((item, index) => {
      if (seen.has(item.code)) {
        ctx.addIssue({
          code: 'custom',
          path: ['items', index, 'code'],
          message: `№ ${item.code} уже є в протоколі`,
        });
      }
      seen.add(item.code);
    });
  });

export type SavePriceProtocolInput = z.input<typeof savePriceProtocolSchema>;
export type SavePriceProtocolData = z.output<typeof savePriceProtocolSchema>;

export const priceProtocolDateQuerySchema = z.object({
  date: z.iso.date('Вкажіть коректну дату'),
});

export type PriceItemDto = { id: string; code: string; name: string; price: number };
export type PriceProtocolDto = {
  id: string;
  number: string;
  approvedDate: string;
  items: PriceItemDto[];
  /** Sets of conditions priced by it: such a protocol is not deleted. */
  usedBy: number;
  version: number;
};

/**
 * The work chosen in a set of conditions, as the API takes it: «<protocol id>:<row id>».
 */
export const priceItemRef = (protocolId: string, itemId: string) => `${protocolId}:${itemId}`;
export const PRICE_ITEM_REF = /^([a-f\d]{24}):([a-f\d]{24})$/i;

/** The work and price kept in a set of conditions: a copy, as it was when chosen. */
export type TuPriceDto = {
  protocolId: string;
  protocolNumber: string;
  protocolDate: string;
  itemId: string;
  code: string;
  name: string;
  /** With VAT, hryvnias: the payment for the conditions is this sum. */
  amount: number;
};
