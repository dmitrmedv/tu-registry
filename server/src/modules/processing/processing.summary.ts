import {
  BILL_STANDARD,
  billLineSums,
  type ConnectionType,
  fromKopecks,
  type InvoiceWorkGroup,
  type ProcessingStage,
} from '@tu-registry/shared';
import type { ClientSession, Types } from 'mongoose';
import mongoose from 'mongoose';
import { Application } from '../applications/application.model';
import { Bill } from '../bills/bill.model';
import { Contract } from '../contracts/contract.model';
import { Invoice } from '../invoices/invoice.model';
import { Project } from '../projects/project.model';
import { ApplicationResponse } from '../responses/response.model';
import { TechnicalConditions } from '../technicalConditions/technicalConditions.model';

type ResponseFacts = {
  outgoingNumber: string;
  responseDate: Date;
  createdAt: Date;
  documentsReceivedAt?: Date | null;
  engineer: Types.ObjectId;
  engineerName: string;
};
type TechnicalConditionsFacts = {
  tuNumber: string;
  customer: string;
  address: string;
  preparedDate: Date;
  gasFlow: number;
  connectionType: ConnectionType;
  engineer: Types.ObjectId;
  engineerName: string;
};

/** In the order given: by date, then by when they were entered. */
export const byResponseOrder = <R extends Pick<ResponseFacts, 'responseDate' | 'createdAt'>>(
  a: R,
  b: R,
) =>
  a.responseDate.getTime() - b.responseDate.getTime() ||
  a.createdAt.getTime() - b.createdAt.getTime();

/** What the documents after the TU in force reached (2026-11-26). */
export type LaterFacts = {
  contract?: boolean;
  project?: boolean;
  /** A bill in force. */
  billed?: boolean;
  /** Every line with a sum of every bill in force paid in full. */
  paid?: boolean;
};

/**
 * The stage from the documents in force (not cancelled): the furthest of the payment, the bill,
 * the project and the contract (2026-11-26); else technical conditions decide; else the last
 * response — with the documents it asked for already in, processing goes on.
 */
export function stageOf(
  responses: Pick<ResponseFacts, 'responseDate' | 'createdAt' | 'documentsReceivedAt'>[],
  technicalConditions: unknown | null,
  later: LaterFacts = {},
): ProcessingStage {
  if (later.paid) return 'PAID';
  if (later.billed) return 'BILL_ISSUED';
  if (later.project) return 'PROJECT_APPROVED';
  if (later.contract) return 'CONTRACT_SIGNED';
  if (technicalConditions) return 'TU_PREPARED';
  const last = [...responses].sort(byResponseOrder).at(-1);
  if (!last) return 'REGISTERED';
  return last.documentsReceivedAt ? 'IN_PROGRESS' : 'RESPONDED';
}

/**
 * What the application keeps about its documents in force. `contractNumbers` — of its contracts
 * not cancelled: the search box finds them too (2026-11-22).
 */
export function summarize(
  responses: ResponseFacts[],
  tu: TechnicalConditionsFacts | null,
  contractNumbers: string[] = [],
  later: Omit<LaterFacts, 'contract'> = {},
) {
  const ordered = [...responses].sort(byResponseOrder);
  const last = ordered.at(-1);
  const engineerIds = [
    ...new Map(
      [...ordered, ...(tu ? [tu] : [])].map((doc) => [String(doc.engineer), doc.engineer]),
    ).values(),
  ];
  return {
    stage: stageOf(ordered, tu, { ...later, contract: contractNumbers.length > 0 }),
    lastResponseDate: last?.responseDate,
    lastResponseNumber: last?.outgoingNumber,
    tuDate: tu?.preparedDate,
    tuNumber: tu?.tuNumber,
    gasFlow: tu?.gasFlow,
    connectionType: tu?.connectionType,
    engineerName: (tu ?? last)?.engineerName,
    engineerIds,
    contractNumber: contractNumbers.at(-1),
    documentNumbers: [
      ...ordered.map((r) => r.outgoingNumber),
      ...(tu ? [tu.tuNumber] : []),
      ...contractNumbers,
    ],
  };
}

type BillFacts = {
  invoiceId?: Types.ObjectId | null;
  contractId: Types.ObjectId;
  lines: { key: string; paidAmountKopecks?: number | null }[];
};
type InvoiceFacts = {
  _id: Types.ObjectId;
  works: { group: InvoiceWorkGroup; name: string; amountKopecks: number }[];
};

/**
 * The project, the bills and their payment (2026-11-26). A bill is paid when each of its lines
 * with a sum (from the calculation, as the bill shows it) has at least that sum paid. A standard
 * connection's bill has one line, the contract's cost (2026-11-29).
 */
async function laterFacts(applicationId: Types.ObjectId, session?: ClientSession) {
  const [project, bills] = await Promise.all([
    Project.exists({ applicationId, active: true }).session(session ?? null),
    Bill.find({ applicationId, active: true })
      .select('invoiceId contractId lines')
      .session(session ?? null)
      .lean<BillFacts[]>(),
  ]);
  if (bills.length === 0) return { project: Boolean(project) };
  const [invoices, contracts] = await Promise.all([
    Invoice.find({
      _id: mongoose.trusted({ $in: bills.flatMap((bill) => bill.invoiceId ?? []) }),
    })
      .select('works')
      .session(session ?? null)
      .lean<InvoiceFacts[]>(),
    Contract.find({
      _id: mongoose.trusted({
        $in: bills.filter((bill) => !bill.invoiceId).map((bill) => bill.contractId),
      }),
    })
      .select('connectionCostKopecks')
      .session(session ?? null)
      .lean<{ _id: Types.ObjectId; connectionCostKopecks?: number | null }[]>(),
  ]);
  const works = new Map(invoices.map((invoice) => [String(invoice._id), invoice.works]));
  const costs = new Map(contracts.map((row) => [String(row._id), row.connectionCostKopecks]));
  const sumsOf = (bill: BillFacts) => {
    if (!bill.invoiceId) {
      const cost = costs.get(String(bill.contractId));
      return cost ? [{ key: BILL_STANDARD, amount: fromKopecks(cost) }] : [];
    }
    return billLineSums(
      (works.get(String(bill.invoiceId)) ?? []).map((work) => ({
        group: work.group,
        name: work.name,
        amount: fromKopecks(work.amountKopecks),
      })),
    );
  };
  const paid = bills.every((bill) => {
    const sums = sumsOf(bill);
    const lines = new Map(bill.lines.map((line) => [line.key, line.paidAmountKopecks ?? 0]));
    return (
      sums.length > 0 &&
      sums.every((sum) => (lines.get(sum.key) ?? 0) >= Math.round(sum.amount * 100))
    );
  });
  return { project: Boolean(project), billed: true, paid };
}

/**
 * Rewrites the application's summary from its documents. Called in the transaction of every
 * change of them (and by `db:migrate`); does not touch the application's version or
 * updatedAt — documents never conflict with an edit of its fields.
 */
export async function recomputeProcessing(applicationId: Types.ObjectId, session?: ClientSession) {
  const notCancelled = { applicationId, cancellation: mongoose.trusted({ $exists: false }) };
  const [responses, tu, contracts] = await Promise.all([
    ApplicationResponse.find(notCancelled)
      .session(session ?? null)
      .lean<ResponseFacts[]>(),
    TechnicalConditions.findOne({ applicationId, active: true })
      .session(session ?? null)
      .lean<TechnicalConditionsFacts>(),
    Contract.find(notCancelled)
      .select('contractNumber customer address')
      .sort({ contractDate: 1, createdAt: 1 })
      .session(session ?? null)
      .lean<{ contractNumber: string; customer: string; address: string }[]>(),
  ]);
  const summary = {
    ...summarize(
      responses,
      tu,
      contracts.map((contract) => contract.contractNumber),
      await laterFacts(applicationId, session),
    ),
    // The customer and the address as the TU and the contracts name them: they may differ
    // from the application's, and the search box finds them too (2026-11-27).
    documentTexts: [
      ...new Set([tu, ...contracts].flatMap((doc) => (doc ? [doc.customer, doc.address] : []))),
    ],
  };
  // Unset what is absent, so nothing stale survives (a cancelled TU's number, say).
  const processing = Object.fromEntries(
    Object.entries(summary).filter(([, value]) => value !== undefined),
  );
  await Application.updateOne(
    { _id: applicationId },
    { $set: { processing } },
    { session, timestamps: false },
  );
  return summary;
}
