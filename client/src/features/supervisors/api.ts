import type {
  CreateInstallationOrganizationInput,
  CreateSupervisorInput,
  InstallationOrganizationDto,
  SupervisorDto,
  UpdateInstallationOrganizationInput,
  UpdateSupervisorInput,
} from '@tu-registry/shared';
import { http } from '@/shared/api/http';

export const supervisorsApi = {
  list: () => http.get<SupervisorDto[]>('/supervisors').then((r) => r.data),
  create: (input: CreateSupervisorInput) =>
    http.post<SupervisorDto>('/supervisors', input).then((r) => r.data),
  update: (id: string, input: UpdateSupervisorInput) =>
    http.patch<SupervisorDto>(`/supervisors/${id}`, input).then((r) => r.data),
};

export const organizationsApi = {
  list: () =>
    http.get<InstallationOrganizationDto[]>('/installation-organizations').then((r) => r.data),
  create: (input: CreateInstallationOrganizationInput) =>
    http
      .post<InstallationOrganizationDto>('/installation-organizations', input)
      .then((r) => r.data),
  update: (id: string, input: UpdateInstallationOrganizationInput) =>
    http
      .patch<InstallationOrganizationDto>(`/installation-organizations/${id}`, input)
      .then((r) => r.data),
};
