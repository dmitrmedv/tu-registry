import {
  type AuditAction,
  type BillDto,
  type BillLineDto,
  billLineName,
  billLineSums,
  billTotals,
  type CancelDocumentInput,
  type CreateBillData,
  formatHryvnias,
  fromKopecks,
  type InvoiceWorkGroup,
  toKopecks,
} from '@tu-registry/shared';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { ApiError } from '../../utils/ApiError';
import { clock } from '../../utils/clock';
import { inTransaction, isDuplicateKey } from '../../utils/db';
import { fromIsoDate, toIsoDate } from '../../utils/kyivDate';
import type { Actor } from '../applications/application.access';
import type { ApplicationDocument } from '../applications/application.dto';
import { loadApplication, loadEditableApplication } from '../applications/application.edit.service';
import { type FieldChange, recordDocumentChange } from '../applications/applicationChange.service';
import { type RequestContext, recordAudit } from '../audit/audit.service';
import { Contract } from '../contracts/contract.model';
import type { ScanRecord } from '../documents/document.dto';
import { assertDocumentDate, regNumberOf } from '../documents/document.rules';
import { Invoice } from '../invoices/invoice.model';
import { deleteStoredFile } from '../scans/scan.storage';
import { findUserSummaries } from '../users/user.service';
import { Bill } from './bill.model';

export type BillLineRecord = {
  key: string;
  billNumber?: string | null;
  billDate?: Date | null;
  paidAmountKopecks?: number | null;
  paidDate?: Date | null;
  scan?: ScanRecord | null;
};

export type BillRecord = {
  _id: Types.ObjectId;
  applicationId: Types.ObjectId;
  invoiceId: Types.ObjectId;
  contractId: Types.ObjectId;
  lines: BillLineRecord[];
  active: boolean;
  cancellation?: { reason: string; at: Date; by: Types.ObjectId } | null;
  createdBy: Types.ObjectId;
  createdAt: Date;
  version: number;
};

type InvoiceSource = {
  _id: Types.ObjectId;
  agreementNumber?: number | null;
  works: { group: InvoiceWorkGroup; name: string; amountKopecks: number }[];
  cancellation?: unknown;
};
type ContractSource = {
  _id: Types.ObjectId;
  contractNumber: string;
  contractDate: Date;
  cancellation?: unknown;
};

export const billConflict = () =>
  new ApiError(
    409,
    'VERSION_CONFLICT',
    'Рахунок щойно змінив інший користувач. Завантажте актуальні дані й повторіть зміни.',
  );
const billNotFound = () => ApiError.notFound('Рахунок не знайдено');
const agreementTaken = () =>
  new ApiError(
    409,
    'DOCUMENT_TAKEN',
    'До цієї додаткової угоди вже є чинний рахунок. Новий можна внести лише після скасування попереднього.',
  );

/** The stored scans of `rows`: for deleting them with the bill or its application. */
export const billFiles = (rows: Pick<BillRecord, 'lines'>[]) =>
  rows.flatMap((row) =>
    (row.lines ?? [])
      .map((line) => line.scan)
      .filter((scan) => !!scan)
      .map((scan) => ({ fileId: scan.fileId, type: 'pdf' as const })),
  );

/** «дод. угода № 2»: how the bill is named in the journals (its numbers are per line). */
const agreementText = (agreementNumber?: number | null) => `дод. угода № ${agreementNumber ?? '—'}`;

/**
 * Journals a change of a bill in the application's «Історія змін» and in the audit. Its
 * numbers and sums are our own: no customer data here.
 */
export async function auditBill(
  action: AuditAction,
  actor: Actor,
  app: ApplicationDocument,
  bill: Pick<BillRecord, '_id'>,
  agreementNumber: number | null | undefined,
  context: RequestContext,
  { changes, ...extra }: { changes?: FieldChange[] } & Record<string, unknown> = {},
  session?: ClientSession,
) {
  const agreement = agreementText(agreementNumber);
  await recordDocumentChange(
    {
      applicationId: app._id,
      actorId: actor.id,
      action,
      // «Рахунок до дод. угоди № 2» in the history: the agreement's number.
      document: { kind: 'BILL', id: bill._id, number: String(agreementNumber ?? '—') },
      changes,
    },
    session,
  );
  await recordAudit(
    {
      action,
      actor: actor.id,
      entityType: 'Bill',
      entityId: bill._id,
      details: {
        applicationId: String(app._id),
        regNumber: await regNumberOf(app),
        agreement,
        ...extra,
        ...(changes && { changes }),
      },
    },
    context,
    session,
  );
}

const sumsOf = (invoice: Pick<InvoiceSource, 'works'> | undefined) =>
  invoice
    ? billLineSums(
        invoice.works.map((work) => ({
          group: work.group,
          name: work.name,
          amount: fromKopecks(work.amountKopecks),
        })),
      )
    : [];

/** The calculation's lines in their order with what was entered, then the lines no longer in it. */
async function toDtos(rows: BillRecord[]): Promise<BillDto[]> {
  const ids = (key: 'invoiceId' | 'contractId') => [
    ...new Set(rows.map((row) => String(row[key]))),
  ];
  const [invoices, contracts, names] = await Promise.all([
    Invoice.find({ _id: mongoose.trusted({ $in: ids('invoiceId') }) })
      .select('agreementNumber works')
      .lean<InvoiceSource[]>(),
    Contract.find({ _id: mongoose.trusted({ $in: ids('contractId') }) })
      .select('contractNumber contractDate')
      .lean<ContractSource[]>(),
    findUserSummaries(
      rows.flatMap((row) => [
        String(row.createdBy),
        row.cancellation ? String(row.cancellation.by) : null,
        ...row.lines.map((line) => (line.scan ? String(line.scan.uploadedBy) : null)),
      ]),
    ),
  ]);
  const invoiceById = new Map(invoices.map((invoice) => [String(invoice._id), invoice]));
  const contractById = new Map(contracts.map((contract) => [String(contract._id), contract]));
  const person = (id: Types.ObjectId) => ({
    id: String(id),
    fullName: names.get(String(id))?.fullName ?? '—',
  });
  const scanDto = (scan?: ScanRecord | null) =>
    scan
      ? {
          name: scan.name,
          size: scan.size,
          uploadedAt: scan.uploadedAt.toISOString(),
          uploadedBy: person(scan.uploadedBy),
        }
      : null;
  const lineDto = (key: string, amount: number | null, line?: BillLineRecord): BillLineDto => ({
    key,
    name: billLineName(key),
    amount,
    billNumber: line?.billNumber ?? null,
    billDate: line?.billDate ? toIsoDate(line.billDate) : null,
    paidAmount:
      typeof line?.paidAmountKopecks === 'number' ? fromKopecks(line.paidAmountKopecks) : null,
    paidDate: line?.paidDate ? toIsoDate(line.paidDate) : null,
    scan: scanDto(line?.scan),
  });

  return rows.map((row) => {
    const invoice = invoiceById.get(String(row.invoiceId));
    const contract = contractById.get(String(row.contractId));
    const sums = sumsOf(invoice);
    const stored = new Map(row.lines.map((line) => [line.key, line]));
    const current = new Set(sums.map((sum) => sum.key));
    return {
      id: String(row._id),
      applicationId: String(row.applicationId),
      invoiceId: String(row.invoiceId),
      agreementNumber: invoice?.agreementNumber ?? null,
      contractId: String(row.contractId),
      contractNumber: contract?.contractNumber ?? null,
      contractDate: contract ? toIsoDate(contract.contractDate) : null,
      lines: [
        ...sums.map((sum) => lineDto(sum.key, sum.amount, stored.get(sum.key))),
        ...row.lines
          .filter((line) => !current.has(line.key))
          .map((line) => lineDto(line.key, null, line)),
      ],
      totals: billTotals(sums),
      cancellation: row.cancellation
        ? {
            reason: row.cancellation.reason,
            at: row.cancellation.at.toISOString(),
            by: person(row.cancellation.by),
          }
        : null,
      createdBy: person(row.createdBy),
      createdAt: row.createdAt.toISOString(),
      version: row.version,
    };
  });
}

/** A bill of this application (another application's is "not found"). */
export async function loadBill(app: ApplicationDocument, id: string) {
  const bill = await Bill.findOne({ _id: id, applicationId: app._id }).lean<BillRecord>();
  if (!bill) throw billNotFound();
  return bill;
}

/** A bill open to changes: of an editable application, not cancelled. */
export async function loadChangeableBill(applicationId: string, id: string, actor: Actor) {
  const app = await loadEditableApplication(applicationId, actor);
  const bill = await loadBill(app, id);
  if (bill.cancellation) {
    throw new ApiError(409, 'DOCUMENT_CANCELLED', 'Рахунок скасовано: його не можна змінювати');
  }
  return { app, bill };
}

export async function billDto(app: ApplicationDocument, id: string) {
  return (await toDtos([await loadBill(app, id)]))[0]!;
}

/** Every bill of a visible application, cancelled ones too, in the order made. */
export async function listBills(applicationId: string, actor: Actor) {
  const app = await loadApplication(applicationId, actor);
  const rows = await Bill.find({ applicationId: app._id })
    .sort({ createdAt: 1 })
    .lean<BillRecord[]>();
  return toDtos(rows);
}

/** The agreement (a «Розрахунок») of this application; a new choice must be valid. */
async function loadSourceInvoice(app: ApplicationDocument, id: string, mustBeValid: boolean) {
  const invoice = await Invoice.findOne({ _id: id, applicationId: app._id })
    .select('agreementNumber works cancellation')
    .lean<InvoiceSource>();
  if (!invoice || (mustBeValid && invoice.cancellation)) {
    throw new ApiError(
      409,
      'NO_INVOICE',
      'Додаткову угоду не знайдено або її скасовано: оберіть чинний розрахунок.',
    );
  }
  return invoice;
}

async function loadSourceContract(app: ApplicationDocument, id: string, mustBeValid: boolean) {
  const contract = await Contract.findOne({ _id: id, applicationId: app._id })
    .select('contractNumber contractDate cancellation')
    .lean<ContractSource>();
  if (!contract || (mustBeValid && contract.cancellation)) {
    throw new ApiError(
      409,
      'NO_CONTRACT',
      'Договір не знайдено або його скасовано: оберіть чинний договір.',
    );
  }
  return contract;
}

const isoOrNull = (date?: Date | null) => (date ? toIsoDate(date) : null);
const hasData = (line: BillLineRecord) =>
  !!line.billNumber ||
  !!line.billDate ||
  typeof line.paidAmountKopecks === 'number' ||
  !!line.paidDate ||
  !!line.scan;

/** «№ 12 від 03.11.2026, оплачено 1 000,00 грн 05.11.2026»: a line in the journal. */
function lineText(line?: BillLineRecord | null) {
  if (!line || !hasData({ ...line, scan: null })) return null;
  const date = (value?: Date | null) => toIsoDate(value!).split('-').reverse().join('.');
  const bill = [
    line.billNumber ? `№ ${line.billNumber}` : null,
    line.billDate ? `від ${date(line.billDate)}` : null,
  ].filter(Boolean);
  const paid = [
    typeof line.paidAmountKopecks === 'number'
      ? formatHryvnias(fromKopecks(line.paidAmountKopecks))
      : null,
    line.paidDate ? date(line.paidDate) : null,
  ].filter(Boolean);
  return [bill.join(' '), paid.length ? `оплачено ${paid.join(' ')}` : null]
    .filter(Boolean)
    .join(', ');
}

/**
 * The lines to store from the form (2026-11-23): only the calculation's lines and the ones
 * already stored (a work since dropped keeps its data); a line keeps its scan, a line with
 * nothing left goes. Dates are checked when they are new: not before the application, not in
 * the future, on working days. Also the journal's changes.
 */
async function storedLines(
  app: ApplicationDocument,
  input: CreateBillData,
  invoice: InvoiceSource,
  previous: BillLineRecord[],
) {
  const before = new Map(previous.map((line) => [line.key, line]));
  const allowed = new Set([...sumsOf(invoice).map((sum) => sum.key), ...before.keys()]);
  const lines: BillLineRecord[] = [];
  const changes: FieldChange[] = [];
  for (const [index, entry] of input.lines.entries()) {
    if (!allowed.has(entry.key)) {
      throw new ApiError(
        409,
        'UNKNOWN_BILL_LINE',
        `У розрахунку немає рядка «${billLineName(entry.key)}»: оновіть рахунок.`,
      );
    }
    const old = before.get(entry.key);
    for (const field of ['billDate', 'paidDate'] as const) {
      const value = entry[field];
      if (value && value !== isoOrNull(old?.[field])) {
        const label = field === 'billDate' ? 'Дата рахунку' : 'Дата оплати';
        await assertDocumentDate(app, `lines.${index}.${field}`, value, label);
      }
    }
  }
  const keys = [...new Set([...input.lines.map((line) => line.key), ...before.keys()])];
  const entries = new Map(input.lines.map((line) => [line.key, line]));
  for (const key of keys) {
    const entry = entries.get(key);
    const old = before.get(key);
    const line: BillLineRecord = {
      key,
      billNumber: entry?.billNumber ?? null,
      billDate: entry?.billDate ? fromIsoDate(entry.billDate) : null,
      paidAmountKopecks: typeof entry?.paidAmount === 'number' ? toKopecks(entry.paidAmount) : null,
      paidDate: entry?.paidDate ? fromIsoDate(entry.paidDate) : null,
      ...(old?.scan && { scan: old.scan }),
    };
    if (hasData(line)) lines.push(line);
    const from = lineText(old);
    const to = lineText(line);
    // The line by its key: the history names it.
    if (from !== to) changes.push({ field: `line:${key}`, from, to });
  }
  return { lines, changes };
}

/** One valid bill per additional agreement (agreed 2026-11-23). */
export async function createBill(
  applicationId: string,
  input: CreateBillData,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const invoice = await loadSourceInvoice(app, input.invoiceId, true);
  const contract = await loadSourceContract(app, input.contractId, true);
  const { lines } = await storedLines(app, input, invoice, []);
  let created;
  try {
    created = await Bill.create({
      applicationId: app._id,
      invoiceId: invoice._id,
      contractId: contract._id,
      lines,
      createdBy: actor.id,
    });
  } catch (error) {
    if (isDuplicateKey(error)) throw agreementTaken();
    throw error;
  }
  await auditBill('BILL_CREATED', actor, app, created, invoice.agreementNumber, context, {
    contractNumber: contract.contractNumber,
  });
  return billDto(app, String(created._id));
}

/** Changes the bill the user saw (`version`); the lines are replaced as a whole, scans kept. */
export async function updateBill(
  applicationId: string,
  id: string,
  input: CreateBillData & { version: number },
  actor: Actor,
  context: RequestContext,
) {
  const { app, bill } = await loadChangeableBill(applicationId, id, actor);
  if (input.version !== bill.version) throw billConflict();
  const invoiceChanged = input.invoiceId !== String(bill.invoiceId);
  const contractChanged = input.contractId !== String(bill.contractId);
  const invoice = await loadSourceInvoice(app, input.invoiceId, invoiceChanged);
  const contract = await loadSourceContract(app, input.contractId, contractChanged);
  const { lines, changes } = await storedLines(app, input, invoice, bill.lines);
  if (invoiceChanged) {
    const old = await Invoice.findById(bill.invoiceId).select('agreementNumber').lean();
    changes.unshift({
      field: 'invoice',
      from: agreementText(old?.agreementNumber),
      to: agreementText(invoice.agreementNumber),
    });
  }
  if (contractChanged) {
    const old = await Contract.findById(bill.contractId).select('contractNumber').lean();
    changes.unshift({
      field: 'contract',
      from: old?.contractNumber ?? null,
      to: contract.contractNumber,
    });
  }
  if (changes.length === 0) return billDto(app, id);

  try {
    const { matchedCount } = await Bill.updateOne(
      { _id: bill._id, version: bill.version },
      {
        $set: { invoiceId: invoice._id, contractId: contract._id, lines, updatedBy: actor.id },
        $inc: { version: 1 },
      },
    );
    if (matchedCount === 0) throw billConflict();
  } catch (error) {
    if (isDuplicateKey(error)) throw agreementTaken();
    throw error;
  }
  await auditBill('BILL_UPDATED', actor, app, bill, invoice.agreementNumber, context, { changes });
  return billDto(app, id);
}

const agreementOf = async (bill: Pick<BillRecord, 'invoiceId'>) =>
  (await Invoice.findById(bill.invoiceId).select('agreementNumber').lean())?.agreementNumber;

/** A cancelled bill stays in the card (red frame) with its reason; a new one may be made. */
export async function cancelBill(
  applicationId: string,
  id: string,
  input: CancelDocumentInput,
  actor: Actor,
  context: RequestContext,
) {
  const { app, bill } = await loadChangeableBill(applicationId, id, actor);
  if (input.version !== bill.version) throw billConflict();
  const { matchedCount } = await Bill.updateOne(
    { _id: bill._id, version: bill.version },
    {
      $set: {
        active: false,
        cancellation: { reason: input.reason, at: clock.now(), by: actor.id },
        updatedBy: actor.id,
      },
      $inc: { version: 1 },
    },
  );
  if (matchedCount === 0) throw billConflict();
  await auditBill('BILL_CANCELLED', actor, app, bill, await agreementOf(bill), context);
  return billDto(app, id);
}

/** Admin only (enforced by the route); not while another bill to the agreement is valid. */
export async function restoreBill(
  applicationId: string,
  id: string,
  version: number,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const bill = await loadBill(app, id);
  if (!bill.cancellation) throw new ApiError(409, 'NOT_CANCELLED', 'Рахунок не скасовано');
  if (version !== bill.version) throw billConflict();
  try {
    const { matchedCount } = await Bill.updateOne(
      { _id: bill._id, version },
      {
        $unset: { cancellation: 1 },
        $set: { active: true, updatedBy: actor.id },
        $inc: { version: 1 },
      },
    );
    if (matchedCount === 0) throw billConflict();
  } catch (error) {
    if (isDuplicateKey(error)) {
      throw new ApiError(
        409,
        'DOCUMENT_TAKEN',
        'До цієї додаткової угоди вже є інший чинний рахунок: спершу скасуйте його.',
      );
    }
    throw error;
  }
  await auditBill('BILL_RESTORED', actor, app, bill, await agreementOf(bill), context);
  return billDto(app, id);
}

/** Admin only (enforced by the route): the bill and its scans, for good. */
export async function deleteBill(
  applicationId: string,
  id: string,
  version: number,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const bill = await loadBill(app, id);
  if (version !== bill.version) throw billConflict();
  const agreementNumber = await agreementOf(bill);
  await inTransaction(async (session) => {
    const { deletedCount } = await Bill.deleteOne({ _id: bill._id, version }, { session });
    if (deletedCount === 0) throw billConflict();
    await auditBill('BILL_DELETED', actor, app, bill, agreementNumber, context, {}, session);
  });
  // After the commit: a failed deletion must not lose the scans of a bill still in place.
  await Promise.all(billFiles([bill]).map(({ fileId, type }) => deleteStoredFile(fileId, type)));
}
