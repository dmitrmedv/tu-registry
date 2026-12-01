import { Types } from 'mongoose';
import { Bill } from './bill.model';

/**
 * The index «one valid bill per agreement» took every valid bill; a standard connection's bill
 * has no agreement (2026-11-29), so the index now leaves them out under a new name. The old one
 * is dropped. Safe to run repeatedly.
 */
export async function dropBillAgreementIndex() {
  const exists = (await Bill.collection.indexes()).some(
    (index) => index.name === 'one_active_per_invoice',
  );
  if (!exists) return false;
  await Bill.collection.dropIndex('one_active_per_invoice');
  // The new one at once: until it is there, two bills could share an agreement.
  await Bill.syncIndexes();
  return true;
}

type LegacyLine = {
  key: string;
  paidAmountKopecks?: number | null;
  paidDate?: Date | null;
  receipt?: unknown;
  payments?: unknown[];
} & Record<string, unknown>;

/**
 * A line had one payment (its sum, date and receipt) until 2026-12-01; now a list of them.
 * The single one becomes the first in the list. Safe to run repeatedly: only lines with the old
 * fields are touched.
 */
export async function moveBillPaymentsToList() {
  const rows = await Bill.collection
    .find({
      $or: [
        { 'lines.paidAmountKopecks': { $exists: true } },
        { 'lines.paidDate': { $exists: true } },
        { 'lines.receipt': { $exists: true } },
      ],
    })
    .project<{ _id: Types.ObjectId; lines: LegacyLine[] }>({ lines: 1 })
    .toArray();
  for (const row of rows) {
    const lines = row.lines.map(({ paidAmountKopecks, paidDate, receipt, ...line }) => {
      const had = typeof paidAmountKopecks === 'number' || !!paidDate || !!receipt;
      return {
        ...line,
        payments: [
          ...(line.payments ?? []),
          ...(had
            ? [
                {
                  _id: new Types.ObjectId(),
                  amountKopecks: paidAmountKopecks ?? null,
                  date: paidDate ?? null,
                  ...(receipt ? { receipt } : {}),
                },
              ]
            : []),
        ],
      };
    });
    await Bill.collection.updateOne({ _id: row._id }, { $set: { lines } });
  }
  return rows.length;
}
