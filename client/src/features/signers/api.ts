import type {
  CreateSignerInput,
  SignerDocument,
  SignerDto,
  UpdateSignerInput,
} from '@tu-registry/shared';
import { http } from '@/shared/api/http';

export type SignerListParams = { department?: string; document?: SignerDocument };

export const signersApi = {
  /** A user gets their own department's signers whatever `department` says. */
  list: (params: SignerListParams = {}) =>
    http.get<SignerDto[]>('/signers', { params }).then((r) => r.data),
  create: (input: CreateSignerInput) => http.post<SignerDto>('/signers', input).then((r) => r.data),
  update: (id: string, input: UpdateSignerInput) =>
    http.patch<SignerDto>(`/signers/${id}`, input).then((r) => r.data),
};
