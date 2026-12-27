import type { MarkHandoverInput } from '@tu-registry/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { refresh } from '@/shared/api/refresh';
import { processingApi } from './api';

/** Under the application's key: any change of the application or its documents refreshes it. */
export const processingKeys = {
  detail: (applicationId: string) => ['applications', applicationId, 'processing'] as const,
  // Under «applications»: any change of an application or its documents refreshes it.
  workload: ['applications', 'workload'] as const,
  vtvBoard: (year?: number) => ['applications', 'vtv-board', year ?? 'current'] as const,
};

export function useProcessing(applicationId: string) {
  return useQuery({
    queryKey: processingKeys.detail(applicationId),
    queryFn: () => processingApi.get(applicationId),
  });
}

export function useMarkHandover(applicationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ contractId, input }: { contractId: string; input: MarkHandoverInput }) =>
      processingApi.markHandover(applicationId, contractId, input),
    // A refusal too: the documents may have changed since the state was shown.
    onSettled: () => refresh(queryClient, ['applications']),
  });
}

/** The ВТВ's trackers, counted by the server now (2026-12-19). */
export function useWorkload() {
  return useQuery({
    queryKey: processingKeys.workload,
    queryFn: processingApi.workload,
    // The warnings follow the day and the calendar: looked at again now and then (stage 5).
    refetchInterval: 5 * 60_000,
  });
}

/** The head of the ВТВ's dashboard (2026-12-19): refreshed like the trackers. */
export function useVtvBoard(year?: number) {
  return useQuery({
    queryKey: processingKeys.vtvBoard(year),
    queryFn: () => processingApi.vtvBoard(year),
    refetchInterval: 5 * 60_000,
  });
}
