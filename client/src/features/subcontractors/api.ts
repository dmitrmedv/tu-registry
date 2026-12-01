import type {
  CreateSubcontractorInput,
  SubcontractorDto,
  UpdateSubcontractorInput,
} from '@tu-registry/shared';
import { http } from '@/shared/api/http';

export const subcontractorsApi = {
  /** The whole register; `active` narrows it. */
  list: (active?: boolean) =>
    http
      .get<SubcontractorDto[]>('/subcontractors', {
        params: active === undefined ? {} : { active: String(active) },
      })
      .then((r) => r.data),
  create: (input: CreateSubcontractorInput) =>
    http.post<SubcontractorDto>('/subcontractors', input).then((r) => r.data),
  update: (id: string, input: UpdateSubcontractorInput) =>
    http.patch<SubcontractorDto>(`/subcontractors/${id}`, input).then((r) => r.data),
};
