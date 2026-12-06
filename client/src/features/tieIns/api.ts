import type {
  CancelDocumentInput,
  CreateTieInInput,
  TieInDto,
  TieInFileKind,
  UpdateTieInInput,
} from '@tu-registry/shared';
import { http } from '@/shared/api/http';
import { fetchPdf } from '@/shared/lib/pdf';

const base = (applicationId: string) => `/applications/${applicationId}/tie-ins`;

export const tieInsApi = {
  list: (applicationId: string) => http.get<TieInDto[]>(base(applicationId)).then((r) => r.data),
  create: (applicationId: string, input: CreateTieInInput) =>
    http.post<TieInDto>(base(applicationId), input).then((r) => r.data),
  update: (applicationId: string, id: string, input: UpdateTieInInput) =>
    http.patch<TieInDto>(`${base(applicationId)}/${id}`, input).then((r) => r.data),
  cancel: (applicationId: string, id: string, input: CancelDocumentInput) =>
    http.post<TieInDto>(`${base(applicationId)}/${id}/cancel`, input).then((r) => r.data),
  restore: (applicationId: string, id: string, version: number) =>
    http.post<TieInDto>(`${base(applicationId)}/${id}/restore`, { version }).then((r) => r.data),
  /** For good, with its files; an admin only. */
  remove: async (applicationId: string, id: string, version: number) => {
    await http.delete(`${base(applicationId)}/${id}`, { params: { version } });
  },
  uploadFile: (
    applicationId: string,
    id: string,
    kind: TieInFileKind,
    file: File,
    onProgress?: (percent: number) => void,
  ) => {
    const form = new FormData();
    form.append('scan', file);
    return http
      .put<TieInDto>(`${base(applicationId)}/${id}/files/${kind}`, form, {
        onUploadProgress: (event) => {
          if (event.total) onProgress?.(Math.round((event.loaded / event.total) * 100));
        },
      })
      .then((r) => r.data);
  },
  removeFile: (applicationId: string, id: string, kind: TieInFileKind) =>
    http.delete<TieInDto>(`${base(applicationId)}/${id}/files/${kind}`).then((r) => r.data),
  file: (applicationId: string, id: string, kind: TieInFileKind) =>
    fetchPdf(`${base(applicationId)}/${id}/files/${kind}`),
};
