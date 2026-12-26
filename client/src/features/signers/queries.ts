import type { UpdateSignerInput } from '@tu-registry/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { refresh } from '@/shared/api/refresh';
import { type SignerListParams, signersApi } from './api';

export const signerKeys = {
  all: ['signers'] as const,
  list: (params: SignerListParams) =>
    [...signerKeys.all, params.department ?? 'all', params.document ?? 'all'] as const,
};

export function useSigners(params: SignerListParams = {}, enabled = true) {
  return useQuery({
    queryKey: signerKeys.list(params),
    queryFn: () => signersApi.list(params),
    enabled,
  });
}

function useSignersMutation<TVariables, TResult>(fn: (v: TVariables) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => refresh(queryClient, signerKeys.all),
  });
}

export const useCreateSigner = () => useSignersMutation(signersApi.create);
export const useUpdateSigner = () =>
  useSignersMutation(({ id, input }: { id: string; input: UpdateSignerInput }) =>
    signersApi.update(id, input),
  );
