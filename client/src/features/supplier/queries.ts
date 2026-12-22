import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supplierApi } from './api';

export const supplierKeys = { all: ['supplier'] as const };

/** The supplier's details (2026-12-20): on the bills the registry makes. */
export function useSupplier() {
  return useQuery({ queryKey: supplierKeys.all, queryFn: supplierApi.get });
}

export function useUpdateSupplier() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: supplierApi.update,
    onSuccess: (saved) => queryClient.setQueryData(supplierKeys.all, saved),
  });
}
