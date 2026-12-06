import { type AgreementSigner, SIGNER_FIELDS, type SignerDocument } from '@tu-registry/shared';
import { Department } from '../departments/department.model';
import { Signer } from './signer.model';
import { signerFields } from './signer.service';

const hasAny = (signer: AgreementSigner) => SIGNER_FIELDS.some((field) => signer[field]);
const same = (a: AgreementSigner, b: AgreementSigner) =>
  SIGNER_FIELDS.every((field) => a[field] === b[field]);

/**
 * 2026-12-01: the signers move from the department (one for the additional agreements, one for
 * the subcontracts) into the register of signers, each the default for its documents; the same
 * person for both becomes one signer. A department that has signers in the register already is
 * left as it is, so running it again changes nothing. The old fields stay unused.
 */
export async function moveDepartmentSignersToRegister() {
  const departments = await Department.find().select('signer subcontractSigner').lean<
    {
      _id: string;
      signer?: Partial<AgreementSigner> | null;
      subcontractSigner?: Partial<AgreementSigner> | null;
    }[]
  >();
  let created = 0;
  for (const department of departments) {
    if (await Signer.exists({ department: department._id })) continue;
    const agreement = signerFields(department.signer);
    const subcontract = signerFields(department.subcontractSigner);
    const rows: (AgreementSigner & { documents: SignerDocument[] })[] = [];
    if (hasAny(agreement) && hasAny(subcontract) && same(agreement, subcontract)) {
      rows.push({ ...agreement, documents: ['AGREEMENT', 'SUBCONTRACT'] });
    } else {
      if (hasAny(agreement)) rows.push({ ...agreement, documents: ['AGREEMENT'] });
      if (hasAny(subcontract)) rows.push({ ...subcontract, documents: ['SUBCONTRACT'] });
    }
    for (const row of rows) {
      await Signer.create({ ...row, department: department._id, defaultFor: row.documents });
      created += 1;
    }
  }
  return created;
}
