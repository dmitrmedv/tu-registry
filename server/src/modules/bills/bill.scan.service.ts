import { Types } from 'mongoose';
import { ApiError } from '../../utils/ApiError';
import { clock } from '../../utils/clock';
import type { Actor } from '../applications/application.access';
import type { ApplicationDocument } from '../applications/application.dto';
import { loadApplication } from '../applications/application.edit.service';
import type { RequestContext } from '../audit/audit.service';
import {
  deleteStoredFile,
  looksLikePdf,
  removeFile,
  scanDisplayName,
  scanPath,
  storeScan,
} from '../scans/scan.storage';
import { Bill } from './bill.model';
import {
  auditBill,
  billConflict,
  billDto,
  type BillRecord,
  billSumsOf,
  hasData,
  namingOf,
  loadBill,
  loadChangeableBill,
} from './bill.service';

type UploadedFile = { path: string; originalname: string; size: number };
type ScanRecord = NonNullable<BillRecord['lines'][number]['scan']>;

/**
 * Which scan: a line's bill («scan») or the receipt of one of its payments (2026-12-01: a bill
 * may be paid in parts, each payment with its receipt).
 */
export type BillScanTarget = { key: string } & (
  { kind: 'scan' } | { kind: 'receipt'; paymentId: string }
);

const noLine = () => ApiError.notFound('Рядок рахунку не знайдено');
const noPayment = () => ApiError.notFound('Оплату не знайдено: оновіть рахунок');

/**
 * The target is there: a line of the bill (in the calculation as it stands, or stored before);
 * a receipt's payment stored in it.
 */
async function assertTarget(bill: BillRecord, target: BillScanTarget) {
  const line = bill.lines.find((row) => row.key === target.key);
  if (target.kind === 'receipt') {
    if (!line?.payments?.some((payment) => String(payment._id) === target.paymentId)) {
      throw noPayment();
    }
    return;
  }
  if (line) return;
  if (!(await billSumsOf(bill)).some((sum) => sum.key === target.key)) throw noLine();
}

/** The target's stored scan, if any. */
function scanOf(bill: Pick<BillRecord, 'lines'>, target: BillScanTarget) {
  const line = bill.lines.find((row) => row.key === target.key);
  if (target.kind === 'scan') return line?.scan ?? undefined;
  return (
    line?.payments?.find((payment) => String(payment._id) === target.paymentId)?.receipt ??
    undefined
  );
}

/** Checked before the file is read (a refusal costs no upload), and again when it is stored. */
export async function assertScanEditable(
  applicationId: string,
  id: string,
  target: BillScanTarget,
  actor: Actor,
) {
  const { bill } = await loadChangeableBill(applicationId, id, actor);
  await assertTarget(bill, target);
}

/** The lines with the target's scan set or removed; a line left with nothing goes. */
function withScan(bill: BillRecord, target: BillScanTarget, scan: ScanRecord | null) {
  const exists = bill.lines.some((line) => line.key === target.key);
  const lines = (exists ? bill.lines : [...bill.lines, { key: target.key }]).map((line) => {
    if (line.key !== target.key) return line;
    if (target.kind === 'scan') return { ...line, scan: scan ?? undefined };
    return {
      ...line,
      payments: (line.payments ?? []).map((payment) =>
        String(payment._id) === target.paymentId
          ? { ...payment, receipt: scan ?? undefined }
          : payment,
      ),
    };
  });
  return lines.filter(hasData);
}

async function journal(
  app: ApplicationDocument,
  bill: BillRecord,
  target: BillScanTarget,
  actor: Actor,
  context: RequestContext,
  from: string | null,
  to: string | null,
) {
  // Not the file name: it may well name the customer.
  await auditBill('BILL_UPDATED', actor, app, bill, await namingOf(bill), context, {
    changes: [{ field: `${target.kind}:${target.key}`, from, to }],
  });
}

/**
 * Adds or replaces the target's scan (PDF). A replaced file is deleted. Scans bump the version:
 * the lines are saved as a whole, so a form seen before must not drop the new scan.
 */
export async function attachBillScan(
  applicationId: string,
  id: string,
  target: BillScanTarget,
  file: UploadedFile,
  actor: Actor,
  context: RequestContext,
) {
  try {
    const { app, bill } = await loadChangeableBill(applicationId, id, actor);
    await assertTarget(bill, target);
    if (!(await looksLikePdf(file.path))) {
      throw new ApiError(400, 'SCAN_NOT_PDF', 'Файл не є PDF-документом');
    }
    const previous = scanOf(bill, target);
    const fileId = await storeScan(file.path, 'pdf');
    const stored = {
      fileId,
      name: scanDisplayName(file.originalname),
      size: file.size,
      uploadedAt: clock.now(),
      uploadedBy: new Types.ObjectId(actor.id),
    };
    const { matchedCount } = await Bill.updateOne(
      { _id: bill._id, version: bill.version },
      {
        $set: { lines: withScan(bill, target, stored), updatedBy: actor.id },
        $inc: { version: 1 },
      },
    );
    if (matchedCount === 0) {
      await deleteStoredFile(fileId, 'pdf');
      throw billConflict();
    }
    await journal(app, bill, target, actor, context, previous ? 'файл' : null, 'новий файл');
    if (previous) await deleteStoredFile(previous.fileId, 'pdf');
    return billDto(app, id);
  } finally {
    // Whatever happened, nothing stays in the upload folder (a moved file is already gone).
    await removeFile(file.path);
  }
}

export async function removeBillScan(
  applicationId: string,
  id: string,
  target: BillScanTarget,
  actor: Actor,
  context: RequestContext,
) {
  const { app, bill } = await loadChangeableBill(applicationId, id, actor);
  const current = scanOf(bill, target);
  if (!current) throw ApiError.notFound('Файл не знайдено');
  const { matchedCount } = await Bill.updateOne(
    { _id: bill._id, version: bill.version },
    { $set: { lines: withScan(bill, target, null), updatedBy: actor.id }, $inc: { version: 1 } },
  );
  if (matchedCount === 0) throw billConflict();
  await journal(app, bill, target, actor, context, 'файл', null);
  // After the change: a refused removal must not lose the file still in place.
  await deleteStoredFile(current.fileId, 'pdf');
  return billDto(app, id);
}

/** The target's scan of a visible application's bill, a cancelled one included. */
export async function billScan(
  applicationId: string,
  id: string,
  target: BillScanTarget,
  actor: Actor,
) {
  const app = await loadApplication(applicationId, actor);
  const stored = scanOf(await loadBill(app, id), target);
  if (!stored) throw ApiError.notFound('Файл не знайдено');
  return { path: scanPath(stored.fileId, 'pdf'), name: stored.name, type: 'pdf' as const };
}
