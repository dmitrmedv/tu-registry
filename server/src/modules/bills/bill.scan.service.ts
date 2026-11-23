import { billLineSums, fromKopecks, type InvoiceWorkGroup } from '@tu-registry/shared';
import { Types } from 'mongoose';
import { ApiError } from '../../utils/ApiError';
import { clock } from '../../utils/clock';
import type { Actor } from '../applications/application.access';
import type { ApplicationDocument } from '../applications/application.dto';
import { loadApplication } from '../applications/application.edit.service';
import type { RequestContext } from '../audit/audit.service';
import { Invoice } from '../invoices/invoice.model';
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
  loadBill,
  loadChangeableBill,
} from './bill.service';

type UploadedFile = { path: string; originalname: string; size: number };

const noLine = () => ApiError.notFound('Рядок рахунку не знайдено');

/** A line of the bill: in the calculation as it stands, or stored before. */
async function assertLine(bill: BillRecord, key: string) {
  if (bill.lines.some((line) => line.key === key)) return;
  const invoice = await Invoice.findById(bill.invoiceId)
    .select('works')
    .lean<{ works: { group: InvoiceWorkGroup; name: string; amountKopecks: number }[] }>();
  const sums = billLineSums(
    (invoice?.works ?? []).map((work) => ({
      group: work.group,
      name: work.name,
      amount: fromKopecks(work.amountKopecks),
    })),
  );
  if (!sums.some((sum) => sum.key === key)) throw noLine();
}

const agreementOf = async (bill: BillRecord) =>
  (await Invoice.findById(bill.invoiceId).select('agreementNumber').lean())?.agreementNumber;

/** Checked before the file is read (a refusal costs no upload), and again when it is stored. */
export async function assertScanEditable(
  applicationId: string,
  id: string,
  key: string,
  actor: Actor,
) {
  const { bill } = await loadChangeableBill(applicationId, id, actor);
  await assertLine(bill, key);
}

/** The lines with `key`'s scan set or removed; a line left with nothing goes. */
function withScan(bill: BillRecord, key: string, scan: BillRecord['lines'][number]['scan']) {
  const exists = bill.lines.some((line) => line.key === key);
  const lines = (exists ? bill.lines : [...bill.lines, { key }]).map((line) =>
    line.key === key ? { ...line, scan: scan ?? undefined } : line,
  );
  return lines.filter(
    (line) =>
      line.scan ||
      line.billNumber ||
      line.billDate ||
      typeof line.paidAmountKopecks === 'number' ||
      line.paidDate,
  );
}

async function journal(
  app: ApplicationDocument,
  bill: BillRecord,
  key: string,
  actor: Actor,
  context: RequestContext,
  from: string | null,
  to: string | null,
) {
  // Not the file name: it may well name the customer.
  await auditBill('BILL_UPDATED', actor, app, bill, await agreementOf(bill), context, {
    changes: [{ field: `scan:${key}`, from, to }],
  });
}

/**
 * Adds or replaces a line's scan (PDF). A replaced file is deleted. Scans bump the version: the
 * lines are saved as a whole, so a form seen before must not drop the new scan.
 */
export async function attachBillScan(
  applicationId: string,
  id: string,
  key: string,
  file: UploadedFile,
  actor: Actor,
  context: RequestContext,
) {
  try {
    const { app, bill } = await loadChangeableBill(applicationId, id, actor);
    await assertLine(bill, key);
    if (!(await looksLikePdf(file.path))) {
      throw new ApiError(400, 'SCAN_NOT_PDF', 'Файл не є PDF-документом');
    }
    const previous = bill.lines.find((line) => line.key === key)?.scan;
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
      { $set: { lines: withScan(bill, key, stored), updatedBy: actor.id }, $inc: { version: 1 } },
    );
    if (matchedCount === 0) {
      await deleteStoredFile(fileId, 'pdf');
      throw billConflict();
    }
    await journal(app, bill, key, actor, context, previous ? 'файл' : null, 'новий файл');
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
  key: string,
  actor: Actor,
  context: RequestContext,
) {
  const { app, bill } = await loadChangeableBill(applicationId, id, actor);
  const current = bill.lines.find((line) => line.key === key)?.scan;
  if (!current) throw ApiError.notFound('Файл не знайдено');
  const { matchedCount } = await Bill.updateOne(
    { _id: bill._id, version: bill.version },
    { $set: { lines: withScan(bill, key, null), updatedBy: actor.id }, $inc: { version: 1 } },
  );
  if (matchedCount === 0) throw billConflict();
  await journal(app, bill, key, actor, context, 'файл', null);
  // After the change: a refused removal must not lose the file still in place.
  await deleteStoredFile(current.fileId, 'pdf');
  return billDto(app, id);
}

/** A line's scan of a visible application's bill, a cancelled one included. */
export async function billScan(applicationId: string, id: string, key: string, actor: Actor) {
  const app = await loadApplication(applicationId, actor);
  const stored = (await loadBill(app, id)).lines.find((line) => line.key === key)?.scan;
  if (!stored) throw ApiError.notFound('Файл не знайдено');
  return { path: scanPath(stored.fileId, 'pdf'), name: stored.name, type: 'pdf' as const };
}
