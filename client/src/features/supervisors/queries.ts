import type {
  UpdateInstallationOrganizationInput,
  UpdateSupervisorInput,
} from '@tu-registry/shared';
import { type QueryKey, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { refresh } from '@/shared/api/refresh';
import { organizationsApi, supervisorsApi } from './api';

export const supervisorKeys = { all: ['supervisors'] as const };
export const organizationKeys = { all: ['installation-organizations'] as const };

export function useSupervisors() {
  return useQuery({ queryKey: supervisorKeys.all, queryFn: supervisorsApi.list });
}

export function useInstallationOrganizations() {
  return useQuery({ queryKey: organizationKeys.all, queryFn: organizationsApi.list });
}

function useRegisterMutation<TVariables, TResult>(
  queryKey: QueryKey,
  fn: (v: TVariables) => Promise<TResult>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => refresh(queryClient, queryKey),
  });
}

export const useCreateSupervisor = () =>
  useRegisterMutation(supervisorKeys.all, supervisorsApi.create);
export const useUpdateSupervisor = () =>
  useRegisterMutation(
    supervisorKeys.all,
    ({ id, input }: { id: string; input: UpdateSupervisorInput }) =>
      supervisorsApi.update(id, input),
  );

export const useCreateOrganization = () =>
  useRegisterMutation(organizationKeys.all, organizationsApi.create);
export const useUpdateOrganization = () =>
  useRegisterMutation(
    organizationKeys.all,
    ({ id, input }: { id: string; input: UpdateInstallationOrganizationInput }) =>
      organizationsApi.update(id, input),
  );
