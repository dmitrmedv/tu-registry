import type {
  AgreementDto,
  CancelDocumentInput,
  CreateAgreementInput,
  UpdateAgreementInput,
} from '@tu-registry/shared';
import { http } from '@/shared/api/http';

const base = (applicationId: string) => `/applications/${applicationId}/agreements`;

export const agreementsApi = {
  list: (applicationId: string) =>
    http.get<AgreementDto[]>(base(applicationId)).then((r) => r.data),
  create: (applicationId: string, input: CreateAgreementInput) =>
    http.post<AgreementDto>(base(applicationId), input).then((r) => r.data),
  update: (applicationId: string, id: string, input: UpdateAgreementInput) =>
    http.patch<AgreementDto>(`${base(applicationId)}/${id}`, input).then((r) => r.data),
  cancel: (applicationId: string, id: string, input: CancelDocumentInput) =>
    http.post<AgreementDto>(`${base(applicationId)}/${id}/cancel`, input).then((r) => r.data),
  /** For good; an admin only. */
  remove: async (applicationId: string, id: string, version: number) => {
    await http.delete(`${base(applicationId)}/${id}`, { params: { version } });
  },
};
