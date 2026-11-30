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
