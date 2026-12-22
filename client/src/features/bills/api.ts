import type {
  BillDto,
  CancelDocumentInput,
  CreateBillInput,
  UpdateBillInput,
} from '@tu-registry/shared';
import { http } from '@/shared/api/http';
import { fetchPdf } from '@/shared/lib/pdf';

const base = (applicationId: string) => `/applications/${applicationId}/bills`;
/**
 * A line's bill scan, or the receipt of one of its payments (2026-12-01: a bill may be paid in
 * parts, each payment with its receipt).
 */
export type BillScanTarget = { key: string; paymentId?: string };

/** A line's key may hold any name (an earthworks permit): encoded in the path. */
const scanUrl = (applicationId: string, id: string, { key, paymentId }: BillScanTarget) =>
  `${base(applicationId)}/${id}/lines/${encodeURIComponent(key)}/${
    paymentId ? `payments/${paymentId}/receipt` : 'scan'
  }`;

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
  /** The target's scan (the bill's or a payment's receipt), PDF, in the "scan" field. */
  uploadScan: (applicationId: string, id: string, target: BillScanTarget, file: File) => {
    const form = new FormData();
    form.append('scan', file);
    return http.put<BillDto>(scanUrl(applicationId, id, target), form).then((r) => r.data);
  },
  removeScan: (applicationId: string, id: string, target: BillScanTarget) =>
    http.delete<BillDto>(scanUrl(applicationId, id, target)).then((r) => r.data),
  scan: (applicationId: string, id: string, target: BillScanTarget) =>
    fetchPdf(scanUrl(applicationId, id, target)),
  /** «Сформувати рахунок» (2026-12-20): the line's number, date and text, kept as made. */
  issue: (applicationId: string, id: string, key: string) =>
    http
      .post<BillDto>(`${base(applicationId)}/${id}/lines/${encodeURIComponent(key)}/issue`)
      .then((r) => r.data),
};
