import type { EngineerListQuery, UpdateEngineerInput } from '@tu-registry/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { refresh } from '@/shared/api/refresh';
import { engineersApi } from './api';

export const engineerKeys = {
  all: ['engineers'] as const,
  list: (query: EngineerListQuery) => [...engineerKeys.all, query] as const,
};

/** Accounts for the engineer's «Користувач» (2026-12-19). */
export function useLinkableUsers({ enabled }: { enabled: boolean }) {
  return useQuery({
    queryKey: [...engineerKeys.all, 'linkable-users'],
    queryFn: engineersApi.linkableUsers,
    enabled,
  });
}

export function useEngineers(query: EngineerListQuery = {}) {
  return useQuery({ queryKey: engineerKeys.list(query), queryFn: () => engineersApi.list(query) });
}

function useEngineersMutation<TVariables, TResult>(fn: (v: TVariables) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => refresh(queryClient, engineerKeys.all),
  });
}

export const useCreateEngineer = () => useEngineersMutation(engineersApi.create);
export const useUpdateEngineer = () =>
  useEngineersMutation(({ id, input }: { id: string; input: UpdateEngineerInput }) =>
    engineersApi.update(id, input),
  );
