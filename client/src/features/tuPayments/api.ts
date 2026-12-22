import type {
  SaveTuPaymentInput,
  SetTuPriceInput,
  TechnicalConditionsDto,
  TuPaymentScanKind,
} from '@tu-registry/shared';
import { http } from '@/shared/api/http';
import { fetchPdf } from '@/shared/lib/pdf';

const base = (applicationId: string, tuId: string) =>
  `/applications/${applicationId}/technical-conditions/${tuId}/payment`;

/** Every call answers with the technical conditions, the payment in their `payment`. */
export const tuPaymentApi = {
  /** «Вартість ТУ» (2026-12-21): an item of the price protocol, set on the conditions. */
  setPrice: (applicationId: string, tuId: string, input: SetTuPriceInput) =>
    http
      .put<TechnicalConditionsDto>(
        `/applications/${applicationId}/technical-conditions/${tuId}/price`,
        input,
      )
      .then((r) => r.data),
  save: (applicationId: string, tuId: string, input: SaveTuPaymentInput) =>
    http.put<TechnicalConditionsDto>(base(applicationId, tuId), input).then((r) => r.data),
  remove: (applicationId: string, tuId: string, version: number) =>
    http
      .delete<TechnicalConditionsDto>(base(applicationId, tuId), { params: { version } })
      .then((r) => r.data),
  uploadScan: (
    applicationId: string,
    tuId: string,
    kind: TuPaymentScanKind,
    file: File,
    onProgress?: (percent: number) => void,
  ) => {
    const form = new FormData();
    // The contract's Word document has a field of its own; every scan comes as "scan".
    form.append(kind === 'contractDocument' ? 'document' : 'scan', file);
    return http
      .put<TechnicalConditionsDto>(`${base(applicationId, tuId)}/scans/${kind}`, form, {
        onUploadProgress: (event) =>
          event.total && onProgress?.(Math.round((event.loaded / event.total) * 100)),
      })
      .then((r) => r.data);
  },
  removeScan: (applicationId: string, tuId: string, kind: TuPaymentScanKind) =>
    http
      .delete<TechnicalConditionsDto>(`${base(applicationId, tuId)}/scans/${kind}`)
      .then((r) => r.data),
  /** «Сформувати рахунок» (2026-12-20): the bill on payment with the QR code, kept as made. */
  issue: (applicationId: string, tuId: string) =>
    http.post<TechnicalConditionsDto>(`${base(applicationId, tuId)}/issue`).then((r) => r.data),
  /** The department's next contract number, or the payment's own. */
  nextContractNumber: (applicationId: string, tuId: string) =>
    http
      .get<{ contractNumber: number }>(`${base(applicationId, tuId)}/next-contract-number`)
      .then((r) => r.data.contractNumber),
  scanFile: (applicationId: string, tuId: string, kind: TuPaymentScanKind) =>
    fetchPdf(`${base(applicationId, tuId)}/scans/${kind}`),
};
