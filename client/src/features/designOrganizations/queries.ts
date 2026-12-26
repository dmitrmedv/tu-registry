import type { UpdateDesignOrganizationInput } from '@tu-registry/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { refresh } from '@/shared/api/refresh';
import { designOrganizationsApi } from './api';

export const designOrganizationKeys = { all: ['designOrganizations'] as const };

export function useDesignOrganizations() {
  return useQuery({
    queryKey: designOrganizationKeys.all,
    queryFn: designOrganizationsApi.list,
  });
}

function useDesignOrganizationsMutation<TVariables, TResult>(
  fn: (v: TVariables) => Promise<TResult>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => refresh(queryClient, designOrganizationKeys.all),
  });
}

export const useCreateDesignOrganization = () =>
  useDesignOrganizationsMutation(designOrganizationsApi.create);
export const useUpdateDesignOrganization = () =>
  useDesignOrganizationsMutation(
    ({ id, input }: { id: string; input: UpdateDesignOrganizationInput }) =>
      designOrganizationsApi.update(id, input),
  );
