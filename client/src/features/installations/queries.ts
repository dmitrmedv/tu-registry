import type {
  CancelDocumentInput,
  CreateInstallationInput,
  UpdateInstallationInput,
} from '@tu-registry/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { refresh } from '@/shared/api/refresh';
import { installationsApi as api } from './api';

/** Under the application's key: whatever refreshes the application refreshes these too. */
export const installationsKeys = {
  list: (applicationId: string) => ['applications', applicationId, 'installations'] as const,
};

export function useInstallations(applicationId: string) {
  return useQuery({
    queryKey: installationsKeys.list(applicationId),
    queryFn: () => api.list(applicationId),
  });
}

function useInstallationMutation<TVariables, TResult>(fn: (v: TVariables) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // The application's stage, timeline and history follow its documents.
    onSuccess: () => refresh(queryClient, ['applications']),
  });
}

export const useCreateInstallation = (applicationId: string) =>
  useInstallationMutation((input: CreateInstallationInput) => api.create(applicationId, input));

export const useUpdateInstallation = (applicationId: string) =>
  useInstallationMutation(({ id, input }: { id: string; input: UpdateInstallationInput }) =>
    api.update(applicationId, id, input),
  );

export const useCancelInstallation = (applicationId: string) =>
  useInstallationMutation(({ id, input }: { id: string; input: CancelDocumentInput }) =>
    api.cancel(applicationId, id, input),
  );

export const useRestoreInstallation = (applicationId: string) =>
  useInstallationMutation(({ id, version }: { id: string; version: number }) =>
    api.restore(applicationId, id, version),
  );

export const useDeleteInstallation = (applicationId: string) =>
  useInstallationMutation(({ id, version }: { id: string; version: number }) =>
    api.remove(applicationId, id, version),
  );
