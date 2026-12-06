import type {
  CancelDocumentInput,
  CreateInstallationInput,
  InstallationDto,
  UpdateInstallationInput,
} from '@tu-registry/shared';
import { http } from '@/shared/api/http';

const base = (applicationId: string) => `/applications/${applicationId}/installations`;

export const installationsApi = {
  list: (applicationId: string) =>
    http.get<InstallationDto[]>(base(applicationId)).then((r) => r.data),
  create: (applicationId: string, input: CreateInstallationInput) =>
    http.post<InstallationDto>(base(applicationId), input).then((r) => r.data),
  update: (applicationId: string, id: string, input: UpdateInstallationInput) =>
    http.patch<InstallationDto>(`${base(applicationId)}/${id}`, input).then((r) => r.data),
  cancel: (applicationId: string, id: string, input: CancelDocumentInput) =>
    http.post<InstallationDto>(`${base(applicationId)}/${id}/cancel`, input).then((r) => r.data),
  restore: (applicationId: string, id: string, version: number) =>
    http
      .post<InstallationDto>(`${base(applicationId)}/${id}/restore`, { version })
      .then((r) => r.data),
  /** For good; an admin only. */
  remove: async (applicationId: string, id: string, version: number) => {
    await http.delete(`${base(applicationId)}/${id}`, { params: { version } });
  },
};
