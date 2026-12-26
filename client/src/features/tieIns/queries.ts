import type {
  CancelDocumentInput,
  CreateTieInInput,
  TieInFileKind,
  UpdateTieInInput,
} from '@tu-registry/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { refresh } from '@/shared/api/refresh';
import { tieInsApi as api } from './api';

/** Under the application's key: whatever refreshes the application refreshes these too. */
export const tieInsKeys = {
  list: (applicationId: string) => ['applications', applicationId, 'tie-ins'] as const,
};

export function useTieIns(applicationId: string) {
  return useQuery({
    queryKey: tieInsKeys.list(applicationId),
    queryFn: () => api.list(applicationId),
  });
}

function useTieInMutation<TVariables, TResult>(fn: (v: TVariables) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // The application's stage, timeline and history follow its documents.
    onSuccess: () => refresh(queryClient, ['applications']),
  });
}

export const useCreateTieIn = (applicationId: string) =>
  useTieInMutation((input: CreateTieInInput) => api.create(applicationId, input));

export const useUpdateTieIn = (applicationId: string) =>
  useTieInMutation(({ id, input }: { id: string; input: UpdateTieInInput }) =>
    api.update(applicationId, id, input),
  );

export const useCancelTieIn = (applicationId: string) =>
  useTieInMutation(({ id, input }: { id: string; input: CancelDocumentInput }) =>
    api.cancel(applicationId, id, input),
  );

export const useRestoreTieIn = (applicationId: string) =>
  useTieInMutation(({ id, version }: { id: string; version: number }) =>
    api.restore(applicationId, id, version),
  );

export const useDeleteTieIn = (applicationId: string) =>
  useTieInMutation(({ id, version }: { id: string; version: number }) =>
    api.remove(applicationId, id, version),
  );

export const useUploadTieInFile = (applicationId: string) =>
  useTieInMutation(
    ({
      id,
      kind,
      file,
      onProgress,
    }: {
      id: string;
      kind: TieInFileKind;
      file: File;
      onProgress?: (p: number) => void;
    }) => api.uploadFile(applicationId, id, kind, file, onProgress),
  );

export const useRemoveTieInFile = (applicationId: string) =>
  useTieInMutation(({ id, kind }: { id: string; kind: TieInFileKind }) =>
    api.removeFile(applicationId, id, kind),
  );
