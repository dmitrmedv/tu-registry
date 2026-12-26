import type {
  BillDto,
  CancelDocumentInput,
  CreateBillInput,
  UpdateBillInput,
} from '@tu-registry/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { refresh } from '@/shared/api/refresh';
import { billsApi as api, type BillScanTarget } from './api';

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
    onSuccess: () => refresh(queryClient, ['applications']),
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

type ScanTarget = { id: string; target: BillScanTarget };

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
      return refresh(queryClient, ['applications']);
    },
  });
}

export const useUploadBillScan = (applicationId: string) =>
  useBillScanMutation(applicationId, ({ id, target, file }: ScanTarget & { file: File }) =>
    api.uploadScan(applicationId, id, target, file),
  );

export const useRemoveBillScan = (applicationId: string) =>
  useBillScanMutation(applicationId, ({ id, target }: ScanTarget) =>
    api.removeScan(applicationId, id, target),
  );

export const useDeleteBill = (applicationId: string) =>
  useBillMutation(({ id, version }: { id: string; version: number }) =>
    api.remove(applicationId, id, version),
  );

/** «Сформувати рахунок» (2026-12-20): the bill changed goes into the list at once, like a scan. */
export const useIssueBillLine = (applicationId: string) =>
  useBillScanMutation(applicationId, ({ id, key }: { id: string; key: string }) =>
    api.issue(applicationId, id, key),
  );
