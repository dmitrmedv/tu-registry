import type { UpdateSubcontractorInput } from '@tu-registry/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { refresh } from '@/shared/api/refresh';
import { subcontractorsApi } from './api';

export const subcontractorKeys = {
  all: ['subcontractors'] as const,
  list: (active?: boolean) => [...subcontractorKeys.all, active ?? 'all'] as const,
};

export function useSubcontractors(active?: boolean) {
  return useQuery({
    queryKey: subcontractorKeys.list(active),
    queryFn: () => subcontractorsApi.list(active),
  });
}

function useSubcontractorsMutation<TVariables, TResult>(fn: (v: TVariables) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => refresh(queryClient, subcontractorKeys.all),
  });
}

export const useCreateSubcontractor = () => useSubcontractorsMutation(subcontractorsApi.create);
export const useUpdateSubcontractor = () =>
  useSubcontractorsMutation(({ id, input }: { id: string; input: UpdateSubcontractorInput }) =>
    subcontractorsApi.update(id, input),
  );
