import type {
  CreateDesignOrganizationInput,
  DesignOrganizationDto,
  UpdateDesignOrganizationInput,
} from '@tu-registry/shared';
import { http } from '@/shared/api/http';

export const designOrganizationsApi = {
  /** The whole register, expired licenses too. */
  list: () => http.get<DesignOrganizationDto[]>('/design-organizations').then((r) => r.data),
  create: (input: CreateDesignOrganizationInput) =>
    http.post<DesignOrganizationDto>('/design-organizations', input).then((r) => r.data),
  update: (id: string, input: UpdateDesignOrganizationInput) =>
    http.patch<DesignOrganizationDto>(`/design-organizations/${id}`, input).then((r) => r.data),
};
