import type { BillScanKind } from '@tu-registry/shared';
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
  namingOf,
  loadBill,
  loadChangeableBill,
} from './bill.service';

type UploadedFile = { path: string; originalname: string; size: number };

const noLine = () => ApiError.notFound('Рядок рахунку не знайдено');

/** A line of the bill: in the calculation (or the standard contract) as it stands, or stored before. */
async function assertLine(bill: BillRecord, key: string) {
  if (bill.lines.some((line) => line.key === key)) return;
  if (!(await billSumsOf(bill)).some((sum) => sum.key === key)) throw noLine();
}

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

/** The lines with `key`'s scan of `kind` set or removed; a line left with nothing goes. */
function withScan(
  bill: BillRecord,
  key: string,
  kind: BillScanKind,
  scan: BillRecord['lines'][number]['scan'],
) {
  const exists = bill.lines.some((line) => line.key === key);
  const lines = (exists ? bill.lines : [...bill.lines, { key }]).map((line) =>
    line.key === key ? { ...line, [kind]: scan ?? undefined } : line,
  );
  return lines.filter(
    (line) =>
      line.scan ||
      line.receipt ||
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
  kind: BillScanKind,
  actor: Actor,
  context: RequestContext,
  from: string | null,
  to: string | null,
) {
  // Not the file name: it may well name the customer.
  await auditBill('BILL_UPDATED', actor, app, bill, await namingOf(bill), context, {
    changes: [{ field: `${kind}:${key}`, from, to }],
  });
}

/**
 * Adds or replaces a line's scan of `kind` (PDF). A replaced file is deleted. Scans bump the version: the
 * lines are saved as a whole, so a form seen before must not drop the new scan.
 */
export async function attachBillScan(
  applicationId: string,
  id: string,
  key: string,
  kind: BillScanKind,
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
    const previous = bill.lines.find((line) => line.key === key)?.[kind];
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
        $set: { lines: withScan(bill, key, kind, stored), updatedBy: actor.id },
        $inc: { version: 1 },
      },
    );
    if (matchedCount === 0) {
      await deleteStoredFile(fileId, 'pdf');
      throw billConflict();
    }
    await journal(app, bill, key, kind, actor, context, previous ? 'файл' : null, 'новий файл');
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
  kind: BillScanKind,
  actor: Actor,
  context: RequestContext,
) {
  const { app, bill } = await loadChangeableBill(applicationId, id, actor);
  const current = bill.lines.find((line) => line.key === key)?.[kind];
  if (!current) throw ApiError.notFound('Файл не знайдено');
  const { matchedCount } = await Bill.updateOne(
    { _id: bill._id, version: bill.version },
    { $set: { lines: withScan(bill, key, kind, null), updatedBy: actor.id }, $inc: { version: 1 } },
  );
  if (matchedCount === 0) throw billConflict();
  await journal(app, bill, key, kind, actor, context, 'файл', null);
  // After the change: a refused removal must not lose the file still in place.
  await deleteStoredFile(current.fileId, 'pdf');
  return billDto(app, id);
}

/** A line's scan of `kind` of a visible application's bill, a cancelled one included. */
export async function billScan(
  applicationId: string,
  id: string,
  key: string,
  kind: BillScanKind,
  actor: Actor,
) {
  const app = await loadApplication(applicationId, actor);
  const stored = (await loadBill(app, id)).lines.find((line) => line.key === key)?.[kind];
  if (!stored) throw ApiError.notFound('Файл не знайдено');
  return { path: scanPath(stored.fileId, 'pdf'), name: stored.name, type: 'pdf' as const };
}
