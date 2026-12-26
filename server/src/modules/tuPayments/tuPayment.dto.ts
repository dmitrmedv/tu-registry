import { fromKopecks, type ScanDto, type TuPaymentDto } from '@tu-registry/shared';
import mongoose, { type Types } from 'mongoose';
import { toIsoDate } from '../../utils/kyivDate';
import type { ApplicationDocument } from '../applications/application.dto';
import { type BillIssueRecord, issueDto, issueOutdated } from '../bills/billIssue';
import type { ScanRecord } from '../documents/document.dto';
import { findUserSummaries } from '../users/user.service';
import type { TechnicalConditionsRecord } from '../technicalConditions/technicalConditions.service';
import { tuIssueInput } from './tuPayment.issue';
import { TuPayment } from './tuPayment.model';

export type TuPaymentRecord = {
  _id: Types.ObjectId;
  technicalConditionsId: Types.ObjectId;
  applicationId: Types.ObjectId;
  department: string;
  invoiceNumber: string;
  invoiceDate: Date;
  amountKopecks: number;
  paidDate: Date | null;
  paidAmountKopecks?: number | null;
  invoiceScan?: ScanRecord | null;
  receiptScan?: ScanRecord | null;
  actScan?: ScanRecord | null;
  actTransferMonth: string | null;
  contractNumber?: number | null;
  contractDate?: Date | null;
  payer?: string | null;
  contractScan?: ScanRecord | null;
  contractDocument?: ScanRecord | null;
  issue?: BillIssueRecord | null;
  createdBy: Types.ObjectId;
  createdAt: Date;
  version: number;
};

type PaymentFiles = Pick<
  TuPaymentRecord,
  'invoiceScan' | 'receiptScan' | 'actScan' | 'contractScan' | 'contractDocument'
>;

/** The stored files of `rows` (the Word document is .docx), for deleting them for good. */
export const paymentFiles = (rows: PaymentFiles[]) =>
  rows.flatMap((row) => [
    ...[row.invoiceScan, row.receiptScan, row.actScan, row.contractScan]
      .filter((scan) => !!scan)
      .map((scan) => ({ fileId: scan.fileId, type: 'pdf' as const })),
    ...(row.contractDocument
      ? [{ fileId: row.contractDocument.fileId, type: 'docx' as const }]
      : []),
  ]);

/** The fields that hold the payment's files: for loading only them. */
export const PAYMENT_FILE_FIELDS = 'invoiceScan receiptScan actScan contractScan contractDocument';

/**
 * The payments of these technical conditions of `app`, by their id, in API shape; a bill made
 * is checked against what they say now.
 */
export async function paymentDtos(app: ApplicationDocument, tus: TechnicalConditionsRecord[]) {
  const tuIds = tus.map((tu) => tu._id);
  const tuById = new Map(tus.map((tu) => [String(tu._id), tu]));
  const rows = tuIds.length
    ? await TuPayment.find({
        technicalConditionsId: mongoose.trusted({ $in: tuIds }),
      }).lean<TuPaymentRecord[]>()
    : [];
  const names = await findUserSummaries(
    rows.flatMap((row) => [
      String(row.createdBy),
      row.invoiceScan ? String(row.invoiceScan.uploadedBy) : null,
      row.receiptScan ? String(row.receiptScan.uploadedBy) : null,
      row.actScan ? String(row.actScan.uploadedBy) : null,
      row.contractScan ? String(row.contractScan.uploadedBy) : null,
      row.contractDocument ? String(row.contractDocument.uploadedBy) : null,
    ]),
  );
  const person = (id: Types.ObjectId) => ({
    id: String(id),
    fullName: names.get(String(id))?.fullName ?? '—',
  });
  const scanDto = (scan?: ScanRecord | null): ScanDto | null =>
    scan
      ? {
          name: scan.name,
          size: scan.size,
          uploadedAt: scan.uploadedAt.toISOString(),
          uploadedBy: person(scan.uploadedBy),
        }
      : null;
  return new Map(
    rows.map((row): [string, TuPaymentDto] => [
      String(row.technicalConditionsId),
      {
        id: String(row._id),
        invoiceNumber: row.invoiceNumber,
        invoiceDate: toIsoDate(row.invoiceDate),
        amount: fromKopecks(row.amountKopecks),
        paidDate: row.paidDate ? toIsoDate(row.paidDate) : null,
        paidAmount: row.paidAmountKopecks ? fromKopecks(row.paidAmountKopecks) : null,
        actTransferMonth: row.actTransferMonth,
        invoiceScan: scanDto(row.invoiceScan),
        receiptScan: scanDto(row.receiptScan),
        actScan: scanDto(row.actScan),
        contractNumber: row.contractNumber ?? null,
        contractDate: row.contractDate ? toIsoDate(row.contractDate) : null,
        payer: row.payer ?? null,
        contractScan: scanDto(row.contractScan),
        contractDocument: scanDto(row.contractDocument),
        issue: row.issue
          ? issueDto(row.invoiceNumber, toIsoDate(row.invoiceDate), row.issue)
          : null,
        issueOutdated:
          !!row.issue &&
          issueOutdated(
            row.issue,
            tuIssueInput(row, tuById.get(String(row.technicalConditionsId))!, app),
          ),
        createdBy: person(row.createdBy),
        createdAt: row.createdAt.toISOString(),
        version: row.version,
      },
    ]),
  );
}
