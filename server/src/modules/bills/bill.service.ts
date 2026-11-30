import {
  type AuditAction,
  BILL_STANDARD,
  type BillDto,
  type BillLineSum,
  type BillLineDto,
  billLineName,
  billLineSums,
  billTotals,
  type CancelDocumentInput,
  type ConnectionType,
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
import { Agreement } from '../agreements/agreement.model';
import { type RequestContext, recordAudit } from '../audit/audit.service';
import { Contract } from '../contracts/contract.model';
import type { ScanRecord } from '../documents/document.dto';
import { assertDocumentDate, fieldError, regNumberOf } from '../documents/document.rules';
import { Invoice } from '../invoices/invoice.model';
import { recomputeProcessing } from '../processing/processing.summary';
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
  receipt?: ScanRecord | null;
};

export type BillRecord = {
  _id: Types.ObjectId;
  applicationId: Types.ObjectId;
  /** None for a standard connection's bill (2026-11-29): it goes to the contract alone. */
  invoiceId?: Types.ObjectId | null;
  contractId: Types.ObjectId;
  standard?: boolean;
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
  connectionType: ConnectionType;
  connectionCostKopecks?: number | null;
  cancellation?: unknown;
};
const CONTRACT_SOURCE_FIELDS = 'contractNumber contractDate connectionType connectionCostKopecks';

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
// A standard connection has one bill (2026-11-29).
const contractTaken = () =>
  new ApiError(
    409,
    'DOCUMENT_TAKEN',
    'До цього договору вже є чинний рахунок. Новий можна внести лише після скасування попереднього.',
  );

/** The stored scans of `rows`: for deleting them with the bill or its application. */
export const billFiles = (rows: Pick<BillRecord, 'lines'>[]) =>
  rows.flatMap((row) =>
    (row.lines ?? [])
      .flatMap((line) => [line.scan, line.receipt])
      .filter((scan) => !!scan)
      .map((scan) => ({ fileId: scan.fileId, type: 'pdf' as const })),
  );

/** «дод. угода № 2»: how the bill is named in the journals (its numbers are per line). */
const agreementText = (agreementNumber?: number | null) => `дод. угода № ${agreementNumber ?? '—'}`;

/**
 * How the journals name a bill: by its agreement — or, for a standard connection (no agreement),
 * by its contract: «договір № 6441» in the audit, «Рахунок до договору № 6441» in the history.
 */
export type BillNaming = { agreement: string; number: string };
export const agreementNaming = (agreementNumber?: number | null): BillNaming => ({
  agreement: agreementText(agreementNumber),
  number: String(agreementNumber ?? '—'),
});
const contractNaming = (contractNumber?: string | null): BillNaming => ({
  agreement: `договір № ${contractNumber ?? '—'}`,
  number: `договору № ${contractNumber ?? '—'}`,
});

/** The naming of a stored bill, looked up. */
export async function namingOf(bill: Pick<BillRecord, 'invoiceId' | 'contractId'>) {
  if (bill.invoiceId) {
    const invoice = await Invoice.findById(bill.invoiceId).select('agreementNumber').lean();
    return agreementNaming(invoice?.agreementNumber);
  }
  const contract = await Contract.findById(bill.contractId).select('contractNumber').lean();
  return contractNaming(contract?.contractNumber);
}

/**
 * Journals a change of a bill in the application's «Історія змін» and in the audit. Its
 * numbers and sums are our own: no customer data here.
 */
export async function auditBill(
  action: AuditAction,
  actor: Actor,
  app: ApplicationDocument,
  bill: Pick<BillRecord, '_id'>,
  naming: BillNaming,
  context: RequestContext,
  { changes, ...extra }: { changes?: FieldChange[] } & Record<string, unknown> = {},
  session?: ClientSession,
) {
  await recordDocumentChange(
    {
      applicationId: app._id,
      actorId: actor.id,
      action,
      // «Рахунок до дод. угоди № 2» in the history: the agreement's number.
      document: { kind: 'BILL', id: bill._id, number: naming.number },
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
        agreement: naming.agreement,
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

/** A standard connection's one line: the contract's cost (2026-11-29); none while it is not set. */
const standardSums = (
  contract: Pick<ContractSource, 'connectionCostKopecks'> | undefined | null,
): BillLineSum[] =>
  contract?.connectionCostKopecks
    ? [{ key: BILL_STANDARD, amount: fromKopecks(contract.connectionCostKopecks) }]
    : [];

/** The lines with their sums of a stored bill: from its calculation, or its standard contract. */
export async function billSumsOf(bill: Pick<BillRecord, 'invoiceId' | 'contractId'>) {
  if (!bill.invoiceId) {
    return standardSums(
      await Contract.findById(bill.contractId)
        .select('connectionCostKopecks')
        .lean<ContractSource>(),
    );
  }
  return sumsOf(
    (await Invoice.findById(bill.invoiceId).select('works').lean<InvoiceSource>()) ?? undefined,
  );
}

/** The calculation's lines in their order with what was entered, then the lines no longer in it. */
async function toDtos(rows: BillRecord[]): Promise<BillDto[]> {
  const ids = (key: 'invoiceId' | 'contractId') => [
    ...new Set(rows.flatMap((row) => (row[key] ? [String(row[key])] : []))),
  ];
  const [invoices, contracts, payers, names] = await Promise.all([
    Invoice.find({ _id: mongoose.trusted({ $in: ids('invoiceId') }) })
      .select('agreementNumber works')
      .lean<InvoiceSource[]>(),
    Contract.find({ _id: mongoose.trusted({ $in: ids('contractId') }) })
      .select(CONTRACT_SOURCE_FIELDS)
      .lean<ContractSource[]>(),
    // A valid tripartite agreement on the calculation: the bill goes to its payer (2026-11-29).
    Agreement.find({
      invoiceId: mongoose.trusted({ $in: ids('invoiceId') }),
      kind: 'TRIPARTITE',
      active: true,
    })
      .select('invoiceId payer')
      .lean<{ invoiceId: Types.ObjectId; payer?: string | null }[]>(),
    findUserSummaries(
      rows.flatMap((row) => [
        String(row.createdBy),
        row.cancellation ? String(row.cancellation.by) : null,
        ...row.lines.flatMap((line) =>
          [line.scan, line.receipt].map((scan) => (scan ? String(scan.uploadedBy) : null)),
        ),
      ]),
    ),
  ]);
  const invoiceById = new Map(invoices.map((invoice) => [String(invoice._id), invoice]));
  const contractById = new Map(contracts.map((contract) => [String(contract._id), contract]));
  const payerOf = new Map(payers.map((row) => [String(row.invoiceId), row.payer ?? null]));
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
    receipt: scanDto(line?.receipt),
  });

  return rows.map((row) => {
    const invoice = row.invoiceId ? invoiceById.get(String(row.invoiceId)) : undefined;
    const contract = contractById.get(String(row.contractId));
    const sums = row.invoiceId ? sumsOf(invoice) : standardSums(contract);
    const stored = new Map(row.lines.map((line) => [line.key, line]));
    const current = new Set(sums.map((sum) => sum.key));
    return {
      id: String(row._id),
      applicationId: String(row.applicationId),
      invoiceId: row.invoiceId ? String(row.invoiceId) : null,
      agreementNumber: invoice?.agreementNumber ?? null,
      payer: row.invoiceId ? (payerOf.get(String(row.invoiceId)) ?? null) : null,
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
    .select(`${CONTRACT_SOURCE_FIELDS} cancellation`)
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
  !!line.scan ||
  !!line.receipt;

/** «№ 12 від 03.11.2026, оплачено 1 000,00 грн 05.11.2026»: a line in the journal. */
function lineText(line?: BillLineRecord | null) {
  if (!line || !hasData({ ...line, scan: null, receipt: null })) return null;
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
 * already stored (a work since dropped keeps its data); a line keeps its scans, a line with
 * nothing left goes. Dates are checked when they are new: not before the application, not in
 * the future, on working days. Also the journal's changes.
 */
async function storedLines(
  app: ApplicationDocument,
  input: CreateBillData,
  sums: BillLineSum[],
  previous: BillLineRecord[],
) {
  const before = new Map(previous.map((line) => [line.key, line]));
  const allowed = new Set([...sums.map((sum) => sum.key), ...before.keys()]);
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
        // The customer pays on any day, a day off too (2026-11-26).
        await assertDocumentDate(app, `lines.${index}.${field}`, value, label, {
          anyDay: field === 'paidDate',
        });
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
      ...(old?.receipt && { receipt: old.receipt }),
    };
    if (hasData(line)) lines.push(line);
    const from = lineText(old);
    const to = lineText(line);
    // The line by its key: the history names it.
    if (from !== to) changes.push({ field: `line:${key}`, from, to });
  }
  return { lines, changes };
}

/**
 * What the bill goes to: a calculation (its agreement) and a contract — or, for a standard
 * connection (2026-11-29), the contract alone, its cost being the one line. A new choice must
 * be valid; on a change, one kept may since have been cancelled.
 */
async function loadSources(app: ApplicationDocument, input: CreateBillData, previous?: BillRecord) {
  const contract = await loadSourceContract(
    app,
    input.contractId,
    !previous || input.contractId !== String(previous.contractId),
  );
  if (contract.connectionType === 'STANDARD') {
    if (input.invoiceId) {
      throw fieldError(
        'invoiceId',
        'Рахунок за договором на стандартне приєднання — без додаткової угоди',
      );
    }
    if (!contract.connectionCostKopecks) {
      throw new ApiError(
        409,
        'NO_CONNECTION_COST',
        'У договорі не вказано вартість стандартного приєднання: спершу внесіть її в договір.',
      );
    }
    return { contract, invoice: null, sums: standardSums(contract) };
  }
  if (!input.invoiceId) throw fieldError('invoiceId', 'Оберіть додаткову угоду');
  const invoice = await loadSourceInvoice(
    app,
    input.invoiceId,
    !previous || input.invoiceId !== String(previous.invoiceId ?? ''),
  );
  return { contract, invoice, sums: sumsOf(invoice) };
}

const naming = (invoice: InvoiceSource | null, contract: ContractSource) =>
  invoice ? agreementNaming(invoice.agreementNumber) : contractNaming(contract.contractNumber);

/** One valid bill per additional agreement (agreed 2026-11-23), per standard contract (2026-11-29). */
export async function createBill(
  applicationId: string,
  input: CreateBillData,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const { invoice, contract, sums } = await loadSources(app, input);
  const { lines } = await storedLines(app, input, sums, []);
  let created;
  try {
    created = await Bill.create({
      applicationId: app._id,
      ...(invoice ? { invoiceId: invoice._id } : { standard: true }),
      contractId: contract._id,
      lines,
      createdBy: actor.id,
    });
  } catch (error) {
    if (isDuplicateKey(error)) throw invoice ? agreementTaken() : contractTaken();
    throw error;
  }
  await auditBill('BILL_CREATED', actor, app, created, naming(invoice, contract), context, {
    contractNumber: contract.contractNumber,
  });
  // The stage follows the bill and its payment (2026-11-26).
  await recomputeProcessing(app._id);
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
  const { invoice, contract, sums } = await loadSources(app, input, bill);
  const invoiceChanged = String(invoice?._id ?? '') !== String(bill.invoiceId ?? '');
  const contractChanged = input.contractId !== String(bill.contractId);
  const { lines, changes } = await storedLines(app, input, sums, bill.lines);
  if (invoiceChanged) {
    const old = bill.invoiceId
      ? await Invoice.findById(bill.invoiceId).select('agreementNumber').lean()
      : null;
    changes.unshift({
      field: 'invoice',
      from: bill.invoiceId ? agreementText(old?.agreementNumber) : null,
      to: invoice ? agreementText(invoice.agreementNumber) : null,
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
      invoice
        ? {
            $set: { invoiceId: invoice._id, contractId: contract._id, lines, updatedBy: actor.id },
            $unset: { standard: 1 },
            $inc: { version: 1 },
          }
        : {
            $set: { standard: true, contractId: contract._id, lines, updatedBy: actor.id },
            $unset: { invoiceId: 1 },
            $inc: { version: 1 },
          },
    );
    if (matchedCount === 0) throw billConflict();
  } catch (error) {
    if (isDuplicateKey(error)) throw invoice ? agreementTaken() : contractTaken();
    throw error;
  }
  await auditBill('BILL_UPDATED', actor, app, bill, naming(invoice, contract), context, {
    changes,
  });
  // The stage follows the bill and its payment (2026-11-26).
  await recomputeProcessing(app._id);
  return billDto(app, id);
}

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
  await auditBill('BILL_CANCELLED', actor, app, bill, await namingOf(bill), context);
  // The stage follows the bill and its payment (2026-11-26).
  await recomputeProcessing(app._id);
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
        bill.invoiceId
          ? 'До цієї додаткової угоди вже є інший чинний рахунок: спершу скасуйте його.'
          : 'До цього договору вже є інший чинний рахунок: спершу скасуйте його.',
      );
    }
    throw error;
  }
  await auditBill('BILL_RESTORED', actor, app, bill, await namingOf(bill), context);
  // The stage follows the bill and its payment (2026-11-26).
  await recomputeProcessing(app._id);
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
  const named = await namingOf(bill);
  await inTransaction(async (session) => {
    const { deletedCount } = await Bill.deleteOne({ _id: bill._id, version }, { session });
    if (deletedCount === 0) throw billConflict();
    await auditBill('BILL_DELETED', actor, app, bill, named, context, {}, session);
  });
  // After the commit: a failed deletion must not lose the scans of a bill still in place.
  await Promise.all(billFiles([bill]).map(({ fileId, type }) => deleteStoredFile(fileId, type)));
  await recomputeProcessing(app._id);
}
