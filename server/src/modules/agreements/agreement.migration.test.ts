import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { useTestDb } from '../../test/db';
import { addAgreementKinds } from './agreement.migration';
import { Agreement } from './agreement.model';

describe('addAgreementKinds', () => {
  useTestDb();

  it('makes the earlier agreements ordinary; one valid of each kind per calculation, once', async () => {
    await Agreement.collection.createIndex(
      { invoiceId: 1 },
      { unique: true, partialFilterExpression: { active: true }, name: 'one_active_per_invoice' },
    );
    const invoiceId = new Types.ObjectId();
    await Agreement.collection.insertOne({
      applicationId: new Types.ObjectId(),
      contractId: new Types.ObjectId(),
      invoiceId,
      agreementNumber: 1,
      agreementDate: new Date('2026-11-20'),
      amountKopecks: 100,
      active: true,
      createdBy: new Types.ObjectId(),
      version: 1,
    });

    expect(await addAgreementKinds()).toBe(1);
    expect((await Agreement.findOne().lean())?.kind).toBe('REGULAR');
    const names = (await Agreement.collection.indexes()).map((index) => index.name);
    expect(names).toContain('one_active_per_invoice_kind');
    expect(names).not.toContain('one_active_per_invoice');
    expect(await addAgreementKinds()).toBe(0);
  });
});
