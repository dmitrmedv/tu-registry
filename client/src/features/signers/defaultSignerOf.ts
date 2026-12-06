import type { SignerDocument, SignerDto } from '@tu-registry/shared';

/** The department's default signer of `document`, if one is set. */
export const defaultSignerOf = (signers: SignerDto[] | undefined, document: SignerDocument) =>
  signers?.find((row) => row.isActive && row.defaultFor.includes(document));
