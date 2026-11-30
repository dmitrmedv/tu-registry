import type { AgreementSigner } from '@tu-registry/shared';

/** The form's strings: '' for what is not set. */
export const signerInput = (signer: AgreementSigner | undefined) => ({
  person: signer?.person ?? '',
  basis: signer?.basis ?? '',
  position: signer?.position ?? '',
  name: signer?.name ?? '',
  city: signer?.city ?? '',
});
