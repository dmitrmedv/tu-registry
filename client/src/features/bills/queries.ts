import type { CancelDocumentInput, CreateBillInput, UpdateBillInput } from '@tu-registry/shared';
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

export const useUploadBillScan = (applicationId: string) =>
  useBillMutation(({ id, key, file }: { id: string; key: string; file: File }) =>
    api.uploadScan(applicationId, id, key, file),
  );

export const useRemoveBillScan = (applicationId: string) =>
  useBillMutation(({ id, key }: { id: string; key: string }) =>
    api.removeScan(applicationId, id, key),
  );

export const useDeleteBill = (applicationId: string) =>
  useBillMutation(({ id, version }: { id: string; version: number }) =>
    api.remove(applicationId, id, version),
  );
