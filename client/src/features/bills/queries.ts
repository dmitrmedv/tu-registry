import type {
  BillDto,
  BillScanKind,
  CancelDocumentInput,
  CreateBillInput,
  UpdateBillInput,
} from '@tu-registry/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { billsApi as api } from './api';

/** Under the application's key: whatever refreshes the application refreshes these too. */
export const billsKeys = {
  list: (applicationId: string) => ['applications', applicationId, 'bills'] as const,
};

export function useBills(applicationId: string) {
  return useQuery({
    queryKey: billsKeys.list(applicationId),
    queryFn: () => api.list(applicationId),
  });
}

function useBillMutation<TVariables, TResult>(fn: (v: TVariables) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // The application's history follows its documents.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['applications'] }),
  });
}

export const useCreateBill = (applicationId: string) =>
  useBillMutation((input: CreateBillInput) => api.create(applicationId, input));

export const useUpdateBill = (applicationId: string) =>
  useBillMutation(({ id, input }: { id: string; input: UpdateBillInput }) =>
    api.update(applicationId, id, input),
  );

export const useCancelBill = (applicationId: string) =>
  useBillMutation(({ id, input }: { id: string; input: CancelDocumentInput }) =>
    api.cancel(applicationId, id, input),
  );

export const useRestoreBill = (applicationId: string) =>
  useBillMutation(({ id, version }: { id: string; version: number }) =>
    api.restore(applicationId, id, version),
  );

type ScanTarget = { id: string; key: string; kind: BillScanKind };

/**
 * A scan bumps the bill's version: the changed bill goes into the list at once, so the edit form
 * open meanwhile saves with the new version.
 */
function useBillScanMutation<TVariables>(
  applicationId: string,
  fn: (v: TVariables) => Promise<BillDto>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (saved) => {
      queryClient.setQueryData<BillDto[]>(billsKeys.list(applicationId), (bills) =>
        bills?.map((bill) => (bill.id === saved.id ? saved : bill)),
      );
      return queryClient.invalidateQueries({ queryKey: ['applications'] });
    },
  });
}

export const useUploadBillScan = (applicationId: string) =>
  useBillScanMutation(applicationId, ({ id, key, kind, file }: ScanTarget & { file: File }) =>
    api.uploadScan(applicationId, id, key, kind, file),
  );

export const useRemoveBillScan = (applicationId: string) =>
  useBillScanMutation(applicationId, ({ id, key, kind }: ScanTarget) =>
    api.removeScan(applicationId, id, key, kind),
  );

export const useDeleteBill = (applicationId: string) =>
  useBillMutation(({ id, version }: { id: string; version: number }) =>
    api.remove(applicationId, id, version),
  );
