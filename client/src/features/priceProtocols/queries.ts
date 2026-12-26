import type { SavePriceProtocolInput } from '@tu-registry/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { refresh } from '@/shared/api/refresh';
import { priceProtocolsApi } from './api';

export const priceProtocolKeys = {
  all: ['priceProtocols'] as const,
  inForce: (date: string) => ['priceProtocols', 'inForce', date] as const,
};

export function usePriceProtocols() {
  return useQuery({ queryKey: priceProtocolKeys.all, queryFn: priceProtocolsApi.list });
}

/** The protocol in force on `date` ("YYYY-MM-DD"); not asked without a date. */
export function usePriceProtocolInForce(date: string) {
  return useQuery({
    queryKey: priceProtocolKeys.inForce(date),
    queryFn: () => priceProtocolsApi.inForce(date),
    enabled: /^\d{4}-\d{2}-\d{2}$/.test(date),
  });
}

function usePriceProtocolsMutation<TVariables, TResult>(fn: (v: TVariables) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => refresh(queryClient, priceProtocolKeys.all),
  });
}

export const useSavePriceProtocol = () =>
  usePriceProtocolsMutation(({ id, input }: { id?: string; input: SavePriceProtocolInput }) =>
    id ? priceProtocolsApi.update(id, input) : priceProtocolsApi.create(input),
  );
export const useDeletePriceProtocol = () =>
  usePriceProtocolsMutation(({ id, version }: { id: string; version: number }) =>
    priceProtocolsApi.remove(id, version),
  );
