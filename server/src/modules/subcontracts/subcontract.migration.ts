import { Subcontract } from './subcontract.model';

/**
 * Queues of construction (2026-12-13): one valid subcontract per calculation, no longer per
 * application. The old index goes; `db:indexes` makes the new one. Returns whether it was there.
 */
export async function dropSubcontractApplicationIndex() {
  const indexes = await Subcontract.collection.indexes().catch(() => []);
  if (!indexes.some((index) => index.name === 'one_valid_per_application')) return false;
  await Subcontract.collection.dropIndex('one_valid_per_application');
  return true;
}
