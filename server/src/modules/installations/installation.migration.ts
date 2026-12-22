import { Installation } from './installation.model';

/**
 * Queues of construction (2026-12-13): one valid installation of a kind per calculation, no
 * longer per application. The old index goes; `db:indexes` makes the new one.
 */
export async function dropInstallationKindIndex() {
  const indexes = await Installation.collection.indexes().catch(() => []);
  if (!indexes.some((index) => index.name === 'one_valid_per_kind')) return false;
  await Installation.collection.dropIndex('one_valid_per_kind');
  return true;
}
