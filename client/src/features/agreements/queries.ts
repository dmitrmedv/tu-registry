import type {
  CancelDocumentInput,
  CreateAgreementInput,
  UpdateAgreementInput,
} from '@tu-registry/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { refresh } from '@/shared/api/refresh';
import { agreementsApi as api } from './api';

/** Under the application's key: whatever refreshes the application refreshes these too. */
export const agreementsKeys = {
  list: (applicationId: string) => ['applications', applicationId, 'agreements'] as const,
};

export function useAgreements(applicationId: string) {
  return useQuery({
    queryKey: agreementsKeys.list(applicationId),
    queryFn: () => api.list(applicationId),
  });
}

function useAgreementMutation<TVariables, TResult>(fn: (v: TVariables) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // The application's history follows its documents.
    onSuccess: () => refresh(queryClient, ['applications']),
  });
}

export const useCreateAgreement = (applicationId: string) =>
  useAgreementMutation((input: CreateAgreementInput) => api.create(applicationId, input));

export const useUpdateAgreement = (applicationId: string) =>
  useAgreementMutation(({ id, input }: { id: string; input: UpdateAgreementInput }) =>
    api.update(applicationId, id, input),
  );

export const useCancelAgreement = (applicationId: string) =>
  useAgreementMutation(({ id, input }: { id: string; input: CancelDocumentInput }) =>
    api.cancel(applicationId, id, input),
  );

export const useDeleteAgreement = (applicationId: string) =>
  useAgreementMutation(({ id, version }: { id: string; version: number }) =>
    api.remove(applicationId, id, version),
  );
