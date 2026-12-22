import {
  type AuditAction,
  type BillDto,
  type BillLineSum,
  type BillLineDto,
  BILL_CONSTRUCTION,
  BILL_STANDARD,
  BILL_TIE_IN,
  billLineName,
  fullAddress,
  invoiceBillSums,
  billTotals,
  type CancelDocumentInput,
  type ConnectionType,
  type CreateBillData,
  formatHryvnias,
  fromKopecks,
  type InvoiceWorkGroup,
  toKopecks,
} from '@tu-registry/shared';
import mongoose, { type ClientSession, Types } from 'mongoose';
import { ApiError } from '../../utils/ApiError';
import { clock } from '../../utils/clock';
import { inTransaction, isDuplicateKey } from '../../utils/db';
import { fromIsoDate, kyivToday, toIsoDate } from '../../utils/kyivDate';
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
import { issueNextBillNumber } from '../numbering/numbering.service';
import { loadSupplierDetails } from '../supplier/supplier.service';
import { Bill } from './bill.model';
import {
  type BillIssueRecord,
  type IssueInput,
  issueDto,
  issueOutdated,
  makeIssue,
  noSupplier,
} from './billIssue';

export type BillPaymentRecord = {
  _id: Types.ObjectId;
  amountKopecks?: number | null;
  date?: Date | null;
  receipt?: ScanRecord | null;
};

export type BillLineRecord = {
  key: string;
  billNumber?: string | null;
  billDate?: Date | null;
  scan?: ScanRecord | null;
  /** Paid in parts (2026-12-01): each payment with its receipt. */
  payments?: BillPaymentRecord[];
  /** The bill made by the registry (2026-12-20). */
  issue?: BillIssueRecord | null;
};

export type BillRecord = {
  _id: Types.ObjectId;
  applicationId: Types.ObjectId;
  /**
   * The calculation; a standard connection's since 2026-12-01 (none in its bills made before:
   * they went to the contract alone).
   */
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
  standard?: boolean;
  agreementNumber?: number | null;
  works: { group: InvoiceWorkGroup; name: string; amountKopecks: number }[];
  cancellation?: unknown;
};
type ContractSource = {
  _id: Types.ObjectId;
  contractNumber: string;
  contractDate: Date;
  connectionType: ConnectionType;
  cancellation?: unknown;
};
const CONTRACT_SOURCE_FIELDS = 'contractNumber contractDate connectionType';
const INVOICE_SOURCE_FIELDS = 'standard agreementNumber works';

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
      .flatMap((line) => [line.scan, ...(line.payments ?? []).map((payment) => payment.receipt)])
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
export async function namingOf(bill: Pick<BillRecord, 'invoiceId' | 'contractId' | 'standard'>) {
  if (bill.invoiceId && !bill.standard) {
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

/** The lines of a bill with their sums, from its calculation; none without one. */
const sumsOf = (invoice: Pick<InvoiceSource, 'works' | 'standard'> | undefined | null) =>
  invoice
    ? invoiceBillSums({
        standard: invoice.standard,
        works: invoice.works.map((work) => ({
          group: work.group,
          name: work.name,
          amount: fromKopecks(work.amountKopecks),
        })),
      })
    : [];

/** The lines with their sums of a stored bill, from its calculation. */
export async function billSumsOf(bill: Pick<BillRecord, 'invoiceId'>) {
  if (!bill.invoiceId) return [];
  return sumsOf(
    await Invoice.findById(bill.invoiceId).select('standard works').lean<InvoiceSource>(),
  );
}

const lineIssueDto = (line: BillLineRecord, issue: BillIssueRecord) =>
  issueDto(
    line.billNumber ?? String(issue.seq ?? ''),
    toIsoDate(line.billDate ?? issue.issuedAt),
    issue,
  );

/** The calculation's lines in their order with what was entered, then the lines no longer in it. */
async function toDtos(app: ApplicationDocument, rows: BillRecord[]): Promise<BillDto[]> {
  const ids = (key: 'invoiceId' | 'contractId') => [
    ...new Set(rows.flatMap((row) => (row[key] ? [String(row[key])] : []))),
  ];
  const [invoices, contracts, payers, names] = await Promise.all([
    Invoice.find({ _id: mongoose.trusted({ $in: ids('invoiceId') }) })
      .select(INVOICE_SOURCE_FIELDS)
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
          [line.scan, ...(line.payments ?? []).map((payment) => payment.receipt)].map((scan) =>
            scan ? String(scan.uploadedBy) : null,
          ),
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
  const lineDto = (
    key: string,
    amount: number | null,
    line: BillLineRecord | undefined,
    outdated: boolean,
  ): BillLineDto => ({
    key,
    name: billLineName(key),
    amount,
    billNumber: line?.billNumber ?? null,
    billDate: line?.billDate ? toIsoDate(line.billDate) : null,
    scan: scanDto(line?.scan),
    payments: (line?.payments ?? []).map((payment) => ({
      id: String(payment._id),
      amount: typeof payment.amountKopecks === 'number' ? fromKopecks(payment.amountKopecks) : null,
      date: payment.date ? toIsoDate(payment.date) : null,
      receipt: scanDto(payment.receipt),
    })),
    paid: fromKopecks(paidKopecks(line)),
    issue: line?.issue ? lineIssueDto(line, line.issue) : null,
    issueOutdated: outdated,
  });

  return rows.map((row) => {
    const invoice = row.invoiceId ? invoiceById.get(String(row.invoiceId)) : undefined;
    const contract = contractById.get(String(row.contractId));
    const sums = sumsOf(invoice);
    const stored = new Map(row.lines.map((line) => [line.key, line]));
    const current = new Set(sums.map((sum) => sum.key));
    const payer = row.invoiceId ? payerOf.get(String(row.invoiceId)) : null;
    const outdated = (key: string, amount: number | null, line?: BillLineRecord) =>
      !!line && lineIssueOutdated(app, key, amount, line, !!invoice?.standard, contract, payer);
    return {
      id: String(row._id),
      applicationId: String(row.applicationId),
      invoiceId: row.invoiceId ? String(row.invoiceId) : null,
      standard: !!row.standard,
      agreementNumber: invoice?.agreementNumber ?? null,
      payer: row.invoiceId ? (payerOf.get(String(row.invoiceId)) ?? null) : null,
      contractId: String(row.contractId),
      contractNumber: contract?.contractNumber ?? null,
      contractDate: contract ? toIsoDate(contract.contractDate) : null,
      lines: [
        ...sums.map((sum) =>
          lineDto(
            sum.key,
            sum.amount,
            stored.get(sum.key),
            outdated(sum.key, sum.amount, stored.get(sum.key)),
          ),
        ),
        ...row.lines
          .filter((line) => !current.has(line.key))
          .map((line) => lineDto(line.key, null, line, outdated(line.key, null, line))),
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
  return (await toDtos(app, [await loadBill(app, id)]))[0]!;
}

/** Every bill of a visible application, cancelled ones too, in the order made. */
export async function listBills(applicationId: string, actor: Actor) {
  const app = await loadApplication(applicationId, actor);
  const rows = await Bill.find({ applicationId: app._id })
    .sort({ createdAt: 1 })
    .lean<BillRecord[]>();
  return toDtos(app, rows);
}

/** The agreement (a «Розрахунок») of this application; a new choice must be valid. */
async function loadSourceInvoice(app: ApplicationDocument, id: string, mustBeValid: boolean) {
  const invoice = await Invoice.findOne({ _id: id, applicationId: app._id })
    .select(`${INVOICE_SOURCE_FIELDS} cancellation`)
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
/** What a line's payments add up to, in kopecks. */
export const paidKopecks = (line?: Pick<BillLineRecord, 'payments'> | null) =>
  (line?.payments ?? []).reduce((sum, payment) => sum + (payment.amountKopecks ?? 0), 0);
/** A line worth keeping: with a bill's number, date or scan, or a payment. */
export const hasData = (line: BillLineRecord) =>
  !!line.billNumber ||
  !!line.billDate ||
  !!line.scan ||
  !!line.issue ||
  (line.payments?.length ?? 0) > 0;

/**
 * «№ 12 від 03.11.2026, оплачено 1 000,00 грн 05.11.2026; 500,00 грн 20.11.2026»: a line in
 * the journal, its payments in the order entered.
 */
function lineText(line?: BillLineRecord | null) {
  if (!line) return null;
  const date = (value?: Date | null) => toIsoDate(value!).split('-').reverse().join('.');
  const bill = [
    line.billNumber ? `№ ${line.billNumber}` : null,
    line.billDate ? `від ${date(line.billDate)}` : null,
  ].filter(Boolean);
  const paid = (line.payments ?? []).map((payment) =>
    [
      typeof payment.amountKopecks === 'number'
        ? formatHryvnias(fromKopecks(payment.amountKopecks))
        : null,
      payment.date ? date(payment.date) : null,
    ]
      .filter(Boolean)
      .join(' '),
  );
  const text = [bill.join(' '), paid.length ? `оплачено ${paid.join('; ')}` : null]
    .filter(Boolean)
    .join(', ');
  return text || null;
}

/**
 * The lines to store from the form (2026-11-23): only the calculation's lines and the ones
 * already stored (a work since dropped keeps its data); a line keeps its scan, a payment kept
 * (by its id) its receipt; a line with nothing left goes. Dates are checked when they are new:
 * not before the application, not in the future, the bill's on working days. Also the
 * journal's changes and the receipts of the payments removed (deleted once the bill is saved).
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
  const dropped: ScanRecord[] = [];
  for (const [index, entry] of input.lines.entries()) {
    if (!allowed.has(entry.key)) {
      throw new ApiError(
        409,
        'UNKNOWN_BILL_LINE',
        `У розрахунку немає рядка «${billLineName(entry.key)}»: оновіть рахунок.`,
      );
    }
    const old = before.get(entry.key);
    // The bill handed over (2026-12-20): its number and date say what its printed form says.
    if (
      old?.issue &&
      (entry.billNumber !== (old.billNumber ?? null) || entry.billDate !== isoOrNull(old.billDate))
    ) {
      throw fieldError(
        `lines.${index}.billNumber`,
        `Рахунок «${billLineName(entry.key)}» сформовано: його № і дату не змінюють.`,
      );
    }
    if (entry.billDate && entry.billDate !== isoOrNull(old?.billDate)) {
      await assertDocumentDate(app, `lines.${index}.billDate`, entry.billDate, 'Дата рахунку');
    }
    const oldPayments = new Map(
      (old?.payments ?? []).map((payment) => [String(payment._id), payment]),
    );
    for (const [at, payment] of entry.payments.entries()) {
      const kept = payment.id ? oldPayments.get(payment.id) : undefined;
      if (payment.id && !kept) {
        throw new ApiError(
          409,
          'UNKNOWN_BILL_PAYMENT',
          `Оплату рядка «${billLineName(entry.key)}» не знайдено: оновіть рахунок.`,
        );
      }
      if (payment.date !== isoOrNull(kept?.date)) {
        // The customer pays on any day, a day off too (2026-11-26).
        await assertDocumentDate(
          app,
          `lines.${index}.payments.${at}.date`,
          payment.date,
          'Дата оплати',
          {
            anyDay: true,
          },
        );
      }
    }
  }
  const keys = [...new Set([...input.lines.map((line) => line.key), ...before.keys()])];
  const entries = new Map(input.lines.map((line) => [line.key, line]));
  for (const key of keys) {
    const entry = entries.get(key);
    const old = before.get(key);
    const oldPayments = new Map(
      (old?.payments ?? []).map((payment) => [String(payment._id), payment]),
    );
    const payments = (entry?.payments ?? []).map((payment): BillPaymentRecord => {
      const kept = payment.id ? oldPayments.get(payment.id) : undefined;
      return {
        _id: kept?._id ?? new Types.ObjectId(),
        amountKopecks: toKopecks(payment.amount),
        date: fromIsoDate(payment.date),
        ...(kept?.receipt && { receipt: kept.receipt }),
      };
    });
    const keptIds = new Set(payments.map((payment) => String(payment._id)));
    for (const payment of old?.payments ?? []) {
      if (payment.receipt && !keptIds.has(String(payment._id))) dropped.push(payment.receipt);
    }
    const line: BillLineRecord = {
      key,
      // A bill made by the registry keeps its number and date whatever the form sent.
      billNumber: old?.issue ? (old.billNumber ?? null) : (entry?.billNumber ?? null),
      billDate: old?.issue
        ? (old.billDate ?? null)
        : entry?.billDate
          ? fromIsoDate(entry.billDate)
          : null,
      ...(old?.scan && { scan: old.scan }),
      ...(old?.issue && { issue: old.issue }),
      payments,
    };
    if (hasData(line)) lines.push(line);
    const from = lineText(old);
    const to = lineText(line);
    // The line by its key: the history names it.
    if (from !== to) changes.push({ field: `line:${key}`, from, to });
  }
  return { lines, changes, dropped };
}

/**
 * What the bill goes to: a calculation (its agreement) and a contract. A standard connection's
 * bill (2026-12-01) goes to its contract and its standard calculation, whose sum is the one
 * line. A new choice must be valid; on a change, one kept may since have been cancelled.
 */
async function loadSources(app: ApplicationDocument, input: CreateBillData, previous?: BillRecord) {
  const contract = await loadSourceContract(
    app,
    input.contractId,
    !previous || input.contractId !== String(previous.contractId),
  );
  const standard = contract.connectionType === 'STANDARD';
  if (!input.invoiceId) {
    if (standard) {
      throw new ApiError(
        409,
        'NO_INVOICE',
        'Рахунок стандартного приєднання виставляється за розрахунком: спершу внесіть розрахунок.',
      );
    }
    throw fieldError('invoiceId', 'Оберіть додаткову угоду');
  }
  const invoice = await loadSourceInvoice(
    app,
    input.invoiceId,
    !previous || input.invoiceId !== String(previous.invoiceId ?? ''),
  );
  if (standard !== !!invoice.standard) {
    throw fieldError(
      'invoiceId',
      standard
        ? 'Рахунок за договором на стандартне приєднання — за розрахунком стандартного приєднання'
        : 'Розрахунок стандартного приєднання — лише до договору на стандартне приєднання',
    );
  }
  return { contract, invoice, sums: sumsOf(invoice) };
}

const naming = (invoice: InvoiceSource, contract: ContractSource) =>
  invoice.standard
    ? contractNaming(contract.contractNumber)
    : agreementNaming(invoice.agreementNumber);
const taken = (invoice: InvoiceSource) => (invoice.standard ? contractTaken() : agreementTaken());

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
      invoiceId: invoice._id,
      ...(invoice.standard && { standard: true }),
      contractId: contract._id,
      lines,
      createdBy: actor.id,
    });
  } catch (error) {
    if (isDuplicateKey(error)) throw taken(invoice);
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
  const invoiceChanged = String(invoice._id) !== String(bill.invoiceId ?? '');
  const contractChanged = input.contractId !== String(bill.contractId);
  const { lines, changes, dropped } = await storedLines(app, input, sums, bill.lines);
  if (invoiceChanged) {
    const old = bill.invoiceId
      ? await Invoice.findById(bill.invoiceId).select('standard agreementNumber').lean()
      : null;
    const text = (row?: { standard?: boolean | null; agreementNumber?: number | null } | null) =>
      !row
        ? null
        : row.standard
          ? 'розрахунок стандартного приєднання'
          : agreementText(row.agreementNumber);
    changes.unshift({ field: 'invoice', from: text(old), to: text(invoice) });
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
        $set: {
          invoiceId: invoice._id,
          contractId: contract._id,
          lines,
          updatedBy: actor.id,
          ...(invoice.standard && { standard: true }),
        },
        ...(!invoice.standard && { $unset: { standard: 1 } }),
        $inc: { version: 1 },
      },
    );
    if (matchedCount === 0) throw billConflict();
  } catch (error) {
    if (isDuplicateKey(error)) throw taken(invoice);
    throw error;
  }
  await auditBill('BILL_UPDATED', actor, app, bill, naming(invoice, contract), context, {
    changes,
  });
  // After the change: the receipts of the payments removed with it.
  await Promise.all(dropped.map((scan) => deleteStoredFile(scan.fileId, 'pdf')));
  // The stage follows the bill and its payment (2026-11-26).
  await recomputeProcessing(app._id);
  return billDto(app, id);
}

/** «будівельно-монтажні роботи»: what the line pays for, in brackets after the service. */
function serviceDetail(key: string) {
  if (key === BILL_CONSTRUCTION) return 'будівельно-монтажні роботи';
  if (key === BILL_TIE_IN) return 'врізання';
  if (key === BILL_STANDARD) return null;
  return billLineName(key);
}

/**
 * What a line's bill is made of (2026-12-20): its number and date, the calculation's sum, what
 * it pays for, the buyer — the tripartite agreement's payer or the customer — the object's
 * address and the contract. Also what a bill made is checked against: when it says other, it
 * is made again.
 */
function lineIssueInput(
  app: Pick<ApplicationDocument, 'customer' | 'settlement' | 'objectAddress'>,
  key: string,
  amount: number,
  line: { number: string; date: Date },
  standard: boolean,
  contract: Pick<ContractSource, 'contractNumber'> | null | undefined,
  payer: string | null | undefined,
): Omit<IssueInput, 'supplier'> {
  const detail = serviceDetail(key);
  return {
    number: line.number,
    date: line.date,
    amount,
    subject: `${standard ? 'стандартне' : 'нестандартне'} приєднання до газових мереж${detail ? ` (${detail})` : ''}`,
    buyer: payer?.trim() || app.customer,
    address: fullAddress(app.settlement ?? null, app.objectAddress),
    contractNumber: contract?.contractNumber ?? null,
  };
}

/** The line's bill says other than the calculation, contract or application now. */
function lineIssueOutdated(
  app: ApplicationDocument,
  key: string,
  amount: number | null,
  line: BillLineRecord,
  standard: boolean,
  contract: Pick<ContractSource, 'contractNumber'> | null | undefined,
  payer: string | null | undefined,
) {
  if (!line.issue) return false;
  // A work no longer in the calculation, or without a sum: nothing to make it of.
  if (amount === null || amount <= 0) return true;
  return issueOutdated(
    line.issue,
    lineIssueInput(
      app,
      key,
      amount,
      {
        number: line.billNumber ?? String(line.issue.seq ?? ''),
        date: line.billDate ?? line.issue.issuedAt,
      },
      standard,
      contract,
      payer,
    ),
  );
}

/**
 * «Сформувати рахунок» for a line (agreed 2026-12-20). A line without a number gets the next of
 * the registry's numbering (one for the whole company, from 1 each year) and today's Kyiv date;
 * a line numbered by the accounts department keeps its number (today's date when it had none).
 * The bill's text — sum, buyer, address, contract, the supplier's details, the purpose also in
 * its QR code — is kept as made: printing it again gives the same bill. When the calculation,
 * the contract, the payer or the application changed since and the bill says other, it is made
 * again with the changes, under the same number and date.
 */
export async function issueBillLine(
  applicationId: string,
  id: string,
  key: string,
  actor: Actor,
  context: RequestContext,
) {
  const { app, bill } = await loadChangeableBill(applicationId, id, actor);
  const invoice = bill.invoiceId
    ? await Invoice.findById(bill.invoiceId).select(INVOICE_SOURCE_FIELDS).lean<InvoiceSource>()
    : null;
  const sum = sumsOf(invoice).find((row) => row.key === key);
  if (!invoice || !sum || sum.amount <= 0) {
    throw new ApiError(
      409,
      'UNKNOWN_BILL_LINE',
      `У розрахунку немає рядка «${billLineName(key)}» із сумою: оновіть рахунок.`,
    );
  }
  const [contract, tripartite] = await Promise.all([
    Contract.findById(bill.contractId).select(CONTRACT_SOURCE_FIELDS).lean<ContractSource>(),
    Agreement.findOne({ invoiceId: invoice._id, kind: 'TRIPARTITE', active: true })
      .select('payer')
      .lean<{ payer?: string | null }>(),
  ]);
  const standard = !!invoice.standard;
  const made = bill.lines.find((line) => line.key === key);
  if (
    made?.issue &&
    !lineIssueOutdated(app, key, sum.amount, made, standard, contract, tripartite?.payer)
  ) {
    return billDto(app, id);
  }
  const supplier = await loadSupplierDetails();
  if (!supplier) throw noSupplier();
  const today = kyivToday();

  await inTransaction(async (session) => {
    const fresh = await Bill.findOne({ _id: bill._id, version: bill.version })
      .session(session)
      .lean<BillRecord>();
    if (!fresh) throw billConflict();
    const old = fresh.lines.find((line) => line.key === key);
    const seq = old?.billNumber ? null : await issueNextBillNumber(today.year, session);
    const number = old?.billNumber ?? String(seq);
    const date = old?.billDate ?? today.date;
    const issue = await makeIssue({
      ...lineIssueInput(
        app,
        key,
        sum.amount,
        { number, date },
        standard,
        contract,
        tripartite?.payer,
      ),
      // A bill made again keeps the registry's number of the first (2026-12-20).
      seq: seq ?? old?.issue?.seq ?? null,
      supplier,
      actorId: actor.id,
    });
    const line: BillLineRecord = {
      key,
      ...old,
      billNumber: number,
      billDate: date,
      payments: old?.payments ?? [],
      issue,
    };
    const lines = old
      ? fresh.lines.map((row) => (row.key === key ? line : row))
      : [...fresh.lines, line];
    const { matchedCount } = await Bill.updateOne(
      { _id: bill._id, version: bill.version },
      { $set: { lines, updatedBy: actor.id }, $inc: { version: 1 } },
      { session },
    );
    if (matchedCount === 0) throw billConflict();
    await auditBill(
      'BILL_FORMED',
      actor,
      app,
      bill,
      await namingOf(bill),
      context,
      {
        changes: old?.issue
          ? [{ field: `issue:${key}`, from: 'сформовано', to: 'сформовано заново зі змінами' }]
          : [{ field: `line:${key}`, from: lineText(old), to: lineText(line) }],
        line: billLineName(key),
        billNumber: number,
      },
      session,
    );
  });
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
        !bill.standard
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
