import {
  SUPPLIER_FIELDS,
  type SupplierDetails,
  type SupplierDto,
  type UpdateSupplierData,
} from '@tu-registry/shared';
import { ApiError } from '../../utils/ApiError';
import { isDuplicateKey } from '../../utils/db';
import { type RequestContext, recordAudit } from '../audit/audit.service';
import { SUPPLIER_ID, Supplier } from './supplier.model';

type Actor = { id: string };
type SupplierRecord = SupplierDetails & { version: number; updatedAt: Date };

const conflict = () =>
  new ApiError(
    409,
    'VERSION_CONFLICT',
    'Реквізити щойно змінив інший користувач. Завантажте актуальні дані й повторіть зміни.',
  );

const pick = (row: SupplierDetails): SupplierDetails => ({
  name: row.name,
  iban: row.iban,
  bank: row.bank,
  edrpou: row.edrpou,
  taxNumber: row.taxNumber,
  address: row.address,
});

const loadRecord = () => Supplier.findById(SUPPLIER_ID).lean<SupplierRecord>();

/** The details as entered; null until an admin enters them. */
export async function loadSupplierDetails(): Promise<SupplierDetails | null> {
  const row = await loadRecord();
  return row ? pick(row) : null;
}

/** The details on the accounts department's bills (and in the agreement's Word template). */
const INITIAL_DETAILS: SupplierDetails = {
  name: 'АКЦІОНЕРНЕ ТОВАРИСТВО "ОДЕСАГАЗ"',
  iban: 'UA943281680000000026008121614',
  bank: 'ПАТ "МТБ БАНК"',
  edrpou: '03351208',
  taxNumber: '033512015015',
  address: 'Одеська обл., м. Одеса, вул. Одарія, будинок № 1',
};

/** Into an empty record only (2026-12-20): an admin's changes are never overwritten. */
export async function ensureInitialSupplier() {
  if (await Supplier.exists({ _id: SUPPLIER_ID })) return false;
  try {
    await Supplier.create({ _id: SUPPLIER_ID, ...INITIAL_DETAILS });
  } catch (error) {
    if (isDuplicateKey(error)) return false;
    throw error;
  }
  return true;
}

export async function getSupplier(): Promise<SupplierDto> {
  const row = await loadRecord();
  return row
    ? { details: pick(row), version: row.version, updatedAt: row.updatedAt.toISOString() }
    : { details: null, version: 0, updatedAt: null };
}

/**
 * Saves the details the admin saw (`version`, 0 — none yet). The journal names the fields
 * changed with their values: the company's own details, no one's personal data.
 */
export async function updateSupplier(
  input: UpdateSupplierData,
  actor: Actor,
  context: RequestContext,
): Promise<SupplierDto> {
  const { version, ...details } = input;
  const before = await loadRecord();
  if ((before?.version ?? 0) !== version) throw conflict();
  const changes = SUPPLIER_FIELDS.filter((field) => before?.[field] !== details[field]).map(
    (field) => ({ field, from: before?.[field] ?? null, to: details[field] }),
  );
  if (changes.length === 0) return getSupplier();
  try {
    if (before) {
      const { matchedCount } = await Supplier.updateOne(
        { _id: SUPPLIER_ID, version },
        { $set: { ...details, updatedBy: actor.id }, $inc: { version: 1 } },
      );
      if (matchedCount === 0) throw conflict();
    } else {
      await Supplier.create({ _id: SUPPLIER_ID, ...details, updatedBy: actor.id });
    }
  } catch (error) {
    // Two admins saving the first details at once.
    if (isDuplicateKey(error)) throw conflict();
    throw error;
  }
  await recordAudit(
    {
      action: 'SUPPLIER_UPDATED',
      actor: actor.id,
      entityType: 'Supplier',
      entityId: SUPPLIER_ID,
      details: { changes },
    },
    context,
  );
  return getSupplier();
}
