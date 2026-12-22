import {
  type ApplicationDto,
  type ContractDto,
  isNonStandardContract,
  type TechnicalConditionsDto,
} from '@tu-registry/shared';
import { toApiError } from '@/shared/api/apiError';
import { notifyError } from '@/shared/lib/notify';
import { downloadFile } from '@/shared/lib/pdf';
import { useUploadContractFile } from './queries';

/**
 * «Зберегти» of a non-standard contract (agreed 2026-12-16): its Word document is made from the
 * template as the contract was saved, goes up as the contract's document (in place of the one
 * before) and is downloaded for the user. A failure leaves the contract saved (a notification).
 * Other contracts: nothing.
 */
export function useContractDocument(
  app: ApplicationDto | undefined,
  tus: TechnicalConditionsDto[] | undefined,
) {
  const upload = useUploadContractFile(app?.id ?? '');
  return async (contract: ContractDto) => {
    if (!app || !isNonStandardContract(contract.connectionType)) return;
    try {
      const word = await import('./contractDocx');
      const tu = tus?.find((row) => row.id === contract.technicalConditionsId) ?? null;
      const blob = await word.contractDocx({ contract, app, tu });
      const name = word.contractFileName(contract);
      await upload.mutateAsync({ id: contract.id, kind: 'document', file: new File([blob], name) });
      await downloadFile(async () => blob, name);
    } catch (e) {
      notifyError(`Документ договору не сформовано: ${toApiError(e).message}`);
    }
  };
}
