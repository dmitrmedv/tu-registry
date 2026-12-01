import type {
  CancelDocumentInput,
  CreateSubcontractInput,
  SubcontractDraftDto,
  SubcontractDto,
  SubcontractFileKind,
  UpdateSubcontractInput,
} from '@tu-registry/shared';
import { http } from '@/shared/api/http';
import { fetchPdf } from '@/shared/lib/pdf';

const base = (applicationId: string) => `/applications/${applicationId}/subcontracts`;

export const subcontractsApi = {
  list: (applicationId: string) =>
    http.get<SubcontractDto[]>(base(applicationId)).then((r) => r.data),
  /** The next number of the department and today. */
  draft: (applicationId: string) =>
    http.get<SubcontractDraftDto>(`${base(applicationId)}/draft`).then((r) => r.data),
  create: (applicationId: string, input: CreateSubcontractInput) =>
    http.post<SubcontractDto>(base(applicationId), input).then((r) => r.data),
  update: (applicationId: string, id: string, input: UpdateSubcontractInput) =>
    http.patch<SubcontractDto>(`${base(applicationId)}/${id}`, input).then((r) => r.data),
  cancel: (applicationId: string, id: string, input: CancelDocumentInput) =>
    http.post<SubcontractDto>(`${base(applicationId)}/${id}/cancel`, input).then((r) => r.data),
  restore: (applicationId: string, id: string, version: number) =>
    http
      .post<SubcontractDto>(`${base(applicationId)}/${id}/restore`, { version })
      .then((r) => r.data),
  /** For good, with its files; an admin only. */
  remove: async (applicationId: string, id: string, version: number) => {
    await http.delete(`${base(applicationId)}/${id}`, { params: { version } });
  },
  /** The estimate (.imd) goes in the "imd" field, the scans in "scan". */
  uploadFile: (
    applicationId: string,
    id: string,
    kind: SubcontractFileKind,
    file: File,
    onProgress?: (percent: number) => void,
  ) => {
    const form = new FormData();
    form.append(kind === 'estimate' ? 'imd' : 'scan', file);
    return http
      .put<SubcontractDto>(`${base(applicationId)}/${id}/files/${kind}`, form, {
        onUploadProgress: (event) => {
          if (event.total) onProgress?.(Math.round((event.loaded / event.total) * 100));
        },
      })
      .then((r) => r.data);
  },
  removeFile: (applicationId: string, id: string, kind: SubcontractFileKind) =>
    http.delete<SubcontractDto>(`${base(applicationId)}/${id}/files/${kind}`).then((r) => r.data),
  file: (applicationId: string, id: string, kind: SubcontractFileKind) =>
    fetchPdf(`${base(applicationId)}/${id}/files/${kind}`),
};
