import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { useTestDb } from '../../test/db';
import { moveBillPaymentsToList } from './bill.migration';
import { Bill } from './bill.model';

describe('moveBillPaymentsToList', () => {
  useTestDb();

  it('makes a line’s single payment the first of its list, its receipt with it; once', async () => {
    const receipt = {
      fileId: 'f1',
      name: 'Квитанція.pdf',
      size: 4,
      uploadedAt: new Date('2026-11-20'),
      uploadedBy: new Types.ObjectId(),
    };
    await Bill.collection.insertOne({
      applicationId: new Types.ObjectId(),
      invoiceId: new Types.ObjectId(),
      contractId: new Types.ObjectId(),
      lines: [
        {
          key: 'CONSTRUCTION',
          billNumber: '12',
          paidAmountKopecks: 100000,
          paidDate: new Date('2026-11-20'),
          receipt,
        },
        { key: 'TIE_IN', billNumber: '13' },
      ],
      active: true,
      createdBy: new Types.ObjectId(),
      version: 1,
    });

    expect(await moveBillPaymentsToList()).toBe(1);
    const [paid, unpaid] = (await Bill.findOne().lean())!.lines;
    expect(paid).toMatchObject({
      key: 'CONSTRUCTION',
      billNumber: '12',
      payments: [{ amountKopecks: 100000, date: new Date('2026-11-20'), receipt }],
    });
    expect(paid).not.toHaveProperty('paidAmountKopecks');
    expect(paid).not.toHaveProperty('receipt');
    expect(unpaid).toMatchObject({ key: 'TIE_IN', payments: [] });
    expect(await moveBillPaymentsToList()).toBe(0);
  });
});
