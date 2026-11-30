import type {
  BillDto,
  BillScanKind,
  CancelDocumentInput,
  CreateBillInput,
  UpdateBillInput,
} from '@tu-registry/shared';
import { http } from '@/shared/api/http';
import { fetchPdf } from '@/shared/lib/pdf';

const base = (applicationId: string) => `/applications/${applicationId}/bills`;
/** A line's key may hold any name (an earthworks permit): encoded in the path. */
const scanUrl = (applicationId: string, id: string, key: string, kind: BillScanKind) =>
  `${base(applicationId)}/${id}/lines/${encodeURIComponent(key)}/${kind}`;

export const billsApi = {
  list: (applicationId: string) => http.get<BillDto[]>(base(applicationId)).then((r) => r.data),
  create: (applicationId: string, input: CreateBillInput) =>
    http.post<BillDto>(base(applicationId), input).then((r) => r.data),
  update: (applicationId: string, id: string, input: UpdateBillInput) =>
    http.patch<BillDto>(`${base(applicationId)}/${id}`, input).then((r) => r.data),
  cancel: (applicationId: string, id: string, input: CancelDocumentInput) =>
    http.post<BillDto>(`${base(applicationId)}/${id}/cancel`, input).then((r) => r.data),
  restore: (applicationId: string, id: string, version: number) =>
    http.post<BillDto>(`${base(applicationId)}/${id}/restore`, { version }).then((r) => r.data),
  /** For good, with its scans; an admin only. */
  remove: async (applicationId: string, id: string, version: number) => {
    await http.delete(`${base(applicationId)}/${id}`, { params: { version } });
  },
  /** A line's scan of `kind` (the bill's or the receipt's), PDF, in the "scan" field. */
  uploadScan: (applicationId: string, id: string, key: string, kind: BillScanKind, file: File) => {
    const form = new FormData();
    form.append('scan', file);
    return http.put<BillDto>(scanUrl(applicationId, id, key, kind), form).then((r) => r.data);
  },
  removeScan: (applicationId: string, id: string, key: string, kind: BillScanKind) =>
    http.delete<BillDto>(scanUrl(applicationId, id, key, kind)).then((r) => r.data),
  scan: (applicationId: string, id: string, key: string, kind: BillScanKind) =>
    fetchPdf(scanUrl(applicationId, id, key, kind)),
};
