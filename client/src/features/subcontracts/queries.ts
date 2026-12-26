import type {
  CancelDocumentInput,
  CreateSubcontractInput,
  SubcontractFileKind,
  UpdateSubcontractInput,
} from '@tu-registry/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { refresh } from '@/shared/api/refresh';
import { subcontractsApi as api } from './api';

/** Under the application's key: whatever refreshes the application refreshes these too. */
export const subcontractsKeys = {
  list: (applicationId: string) => ['applications', applicationId, 'subcontracts'] as const,
};

export function useSubcontracts(applicationId: string) {
  return useQuery({
    queryKey: subcontractsKeys.list(applicationId),
    queryFn: () => api.list(applicationId),
  });
}

/** A new subcontract's number and date; fetched each time the form opens. */
export function useSubcontractDraft(applicationId: string, enabled: boolean) {
  return useQuery({
    queryKey: [...subcontractsKeys.list(applicationId), 'draft'] as const,
    queryFn: () => api.draft(applicationId),
    enabled,
    gcTime: 0,
  });
}

function useSubcontractMutation<TVariables, TResult>(fn: (v: TVariables) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // The application's timeline and history follow its documents.
    onSuccess: () => refresh(queryClient, ['applications']),
  });
}

export const useCreateSubcontract = (applicationId: string) =>
  useSubcontractMutation((input: CreateSubcontractInput) => api.create(applicationId, input));

export const useUpdateSubcontract = (applicationId: string) =>
  useSubcontractMutation(({ id, input }: { id: string; input: UpdateSubcontractInput }) =>
    api.update(applicationId, id, input),
  );

export const useCancelSubcontract = (applicationId: string) =>
  useSubcontractMutation(({ id, input }: { id: string; input: CancelDocumentInput }) =>
    api.cancel(applicationId, id, input),
  );

export const useRestoreSubcontract = (applicationId: string) =>
  useSubcontractMutation(({ id, version }: { id: string; version: number }) =>
    api.restore(applicationId, id, version),
  );

export const useDeleteSubcontract = (applicationId: string) =>
  useSubcontractMutation(({ id, version }: { id: string; version: number }) =>
    api.remove(applicationId, id, version),
  );

export const useUploadSubcontractFile = (applicationId: string) =>
  useSubcontractMutation(
    ({
      id,
      kind,
      file,
      onProgress,
    }: {
      id: string;
      kind: SubcontractFileKind;
      file: File;
      onProgress?: (p: number) => void;
    }) => api.uploadFile(applicationId, id, kind, file, onProgress),
  );

export const useRemoveSubcontractFile = (applicationId: string) =>
  useSubcontractMutation(({ id, kind }: { id: string; kind: SubcontractFileKind }) =>
    api.removeFile(applicationId, id, kind),
  );
