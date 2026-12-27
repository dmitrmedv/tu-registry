import type {
  CancelDocumentInput,
  CreateResponseInput,
  ResponseDto,
  UpdateResponseInput,
} from '@tu-registry/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { refresh } from '@/shared/api/refresh';
import { responsesApi } from './api';

/** Under the application's key: whatever refreshes the application refreshes these too. */
export const responseKeys = {
  list: (applicationId: string) => ['applications', applicationId, 'responses'] as const,
  nextNumber: (applicationId: string, year: string) =>
    ['applications', applicationId, 'next-response-number', year] as const,
  clarificationDue: (applicationId: string, id: string, date: string) =>
    ['applications', applicationId, 'responses', id, 'clarification-due', date] as const,
};

export function useResponses(applicationId: string) {
  return useQuery({
    queryKey: responseKeys.list(applicationId),
    queryFn: () => responsesApi.list(applicationId),
  });
}

/** The smallest free number in the date's year (2026-12-26); null — not asked. Reserves nothing. */
export function useNextResponseNumber(applicationId: string, date: string | null) {
  return useQuery({
    queryKey: responseKeys.nextNumber(applicationId, date?.slice(0, 4) ?? ''),
    queryFn: () => responsesApi.nextNumber(applicationId, date!),
    enabled: date !== null,
    // Others take numbers meanwhile: asked anew each time the window opens.
    staleTime: 0,
    gcTime: 0,
  });
}

/** The end of the TU term if the customer clarified on `date` (2026-12-27); null — not asked. */
export function useClarificationDue({ applicationId, id }: ResponseDto, date: string | null) {
  return useQuery({
    queryKey: responseKeys.clarificationDue(applicationId, id, date ?? ''),
    queryFn: () => responsesApi.clarificationDue(applicationId, id, date!),
    enabled: date !== null,
  });
}

function useResponseMutation<TVariables, TResult>(fn: (v: TVariables) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // The application's stage, timeline and registry row follow its documents.
    onSuccess: () => refresh(queryClient, ['applications']),
  });
}

export const useCreateResponse = (applicationId: string) =>
  useResponseMutation((input: CreateResponseInput) => responsesApi.create(applicationId, input));

export const useUpdateResponse = (applicationId: string) =>
  useResponseMutation(({ id, input }: { id: string; input: UpdateResponseInput }) =>
    responsesApi.update(applicationId, id, input),
  );

export const useCancelClarification = (applicationId: string) =>
  useResponseMutation(({ id, input }: { id: string; input: CancelDocumentInput }) =>
    responsesApi.cancelClarification(applicationId, id, input),
  );

export const useCancelResponse = (applicationId: string) =>
  useResponseMutation(({ id, input }: { id: string; input: CancelDocumentInput }) =>
    responsesApi.cancel(applicationId, id, input),
  );

export const useRestoreResponse = (applicationId: string) =>
  useResponseMutation(({ id, version }: { id: string; version: number }) =>
    responsesApi.restore(applicationId, id, version),
  );

export const useDeleteResponse = (applicationId: string) =>
  useResponseMutation(({ id, version }: { id: string; version: number }) =>
    responsesApi.remove(applicationId, id, version),
  );

export const useRemoveResponseDocument = (applicationId: string) =>
  useResponseMutation((id: string) => responsesApi.removeDocument(applicationId, id));

export const useUploadResponseDocument = (applicationId: string) =>
  useResponseMutation(({ id, file }: { id: string; file: File }) =>
    responsesApi.uploadDocument(applicationId, id, file),
  );
