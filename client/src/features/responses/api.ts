import type {
  ClarificationDueDto,
  CancelDocumentInput,
  CreateResponseInput,
  NextResponseNumberDto,
  ResponseDto,
  UpdateResponseInput,
} from '@tu-registry/shared';
import { http } from '@/shared/api/http';
import { fetchPdf } from '@/shared/lib/pdf';

const base = (applicationId: string) => `/applications/${applicationId}/responses`;

export const responsesApi = {
  list: (applicationId: string) => http.get<ResponseDto[]>(base(applicationId)).then((r) => r.data),
  /** The number a response of that date would get (2026-12-26). */
  nextNumber: (applicationId: string, date: string) =>
    http
      .get<NextResponseNumberDto>(`${base(applicationId)}/next-number`, { params: { date } })
      .then((r) => r.data.outgoingNumber),
  create: (applicationId: string, input: CreateResponseInput) =>
    http.post<ResponseDto>(base(applicationId), input).then((r) => r.data),
  update: (applicationId: string, id: string, input: UpdateResponseInput) =>
    http.patch<ResponseDto>(`${base(applicationId)}/${id}`, input).then((r) => r.data),
  /** The end of the TU term if the customer clarified on that date (2026-12-27). */
  clarificationDue: (applicationId: string, id: string, date: string) =>
    http
      .get<ClarificationDueDto>(`${base(applicationId)}/${id}/clarification-due`, {
        params: { date },
      })
      .then((r) => r.data),
  cancelClarification: (applicationId: string, id: string, input: CancelDocumentInput) =>
    http
      .post<ResponseDto>(`${base(applicationId)}/${id}/clarification/cancel`, input)
      .then((r) => r.data),
  cancel: (applicationId: string, id: string, input: CancelDocumentInput) =>
    http.post<ResponseDto>(`${base(applicationId)}/${id}/cancel`, input).then((r) => r.data),
  restore: (applicationId: string, id: string, version: number) =>
    http.post<ResponseDto>(`${base(applicationId)}/${id}/restore`, { version }).then((r) => r.data),
  remove: async (applicationId: string, id: string, version: number) => {
    await http.delete(`${base(applicationId)}/${id}`, { params: { version } });
  },
  /** The response as a Word document (2026-12-26), optional. */
  uploadDocument: (applicationId: string, id: string, file: File) => {
    const form = new FormData();
    form.append('document', file);
    return http.put<ResponseDto>(`${base(applicationId)}/${id}/document`, form).then((r) => r.data);
  },
  removeDocument: (applicationId: string, id: string) =>
    http.delete<ResponseDto>(`${base(applicationId)}/${id}/document`).then((r) => r.data),
  documentFile: (applicationId: string, id: string) =>
    fetchPdf(`${base(applicationId)}/${id}/document`),
  /** The current scan, or an earlier one by its id. */
  scanFile: (applicationId: string, id: string, fileId?: string) =>
    fetchPdf(`${base(applicationId)}/${id}/scan`, fileId ? { file: fileId } : undefined),
};
