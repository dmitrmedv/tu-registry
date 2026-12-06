import { DEFAULT_DEPARTMENT } from '@tu-registry/shared';
import mongoose from 'mongoose';
import { Contract } from '../contracts/contract.model';
import { Department } from '../departments/department.model';
import { signerFields as signerOf } from '../signers/signer.service';
import { Agreement } from './agreement.model';

/** The signer of the sample agreement to contract № 5476 (2026-11-27). */
const ODESA_SIGNER = {
  person: 'технічного директора Ладиги Максима Валентиновича',
  basis: 'довіреності №188 від «25» грудня 2025р.',
  position: 'Технічний директор\nАТ «Одесагаз»',
  name: 'М.В. Ладига',
  city: 'м. Одеса',
};

/**
 * 2026-11-27: the operator's signer moved out of the Word template. Одеське gets the template's
 * signer when it has none; agreements without a signer get their contract's department's.
 * Idempotent: returns how many departments and agreements were filled in.
 */
export async function backfillAgreementSigners() {
  const { modifiedCount: departments } = await Department.updateOne(
    { _id: DEFAULT_DEPARTMENT, 'signer.name': mongoose.trusted({ $in: [null, ''] }) },
    { $set: { signer: ODESA_SIGNER } },
  );
  const missing = await Agreement.find({ signer: mongoose.trusted({ $exists: false }) })
    .select('contractId')
    .lean();
  let agreements = 0;
  for (const agreement of missing) {
    const contract = await Contract.findById(agreement.contractId).select('department').lean();
    const department = contract
      ? await Department.findById(contract.department).select('signer').lean()
      : null;
    const { modifiedCount } = await Agreement.updateOne(
      { _id: agreement._id, signer: mongoose.trusted({ $exists: false }) },
      { $set: { signer: signerOf(department?.signer) } },
    );
    agreements += modifiedCount;
  }
  return { departments, agreements };
}

/**
 * 2026-11-29: an agreement is ordinary or tripartite, one valid of each kind per calculation.
 * The agreements made before are ordinary; the index of one per calculation gives way to one per
 * calculation and kind. Idempotent: returns how many agreements got their kind.
 */
export async function addAgreementKinds() {
  const { modifiedCount } = await Agreement.updateMany(
    { kind: mongoose.trusted({ $exists: false }) },
    { $set: { kind: 'REGULAR' } },
  );
  const indexes = await Agreement.collection.indexes().catch(() => []);
  if (indexes.some((index) => index.name === 'one_active_per_invoice')) {
    await Agreement.collection.dropIndex('one_active_per_invoice');
  }
  await Agreement.syncIndexes();
  return modifiedCount;
}
