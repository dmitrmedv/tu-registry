import type { HandoverDto } from '@tu-registry/shared';
import type { Types } from 'mongoose';
import { toIsoDate } from '../../utils/kyivDate';
import type { ContractRecord } from '../contracts/contract.dto';
import type { TechnicalConditionsRecord } from '../technicalConditions/technicalConditions.service';
import type { TuPaymentRecord } from '../tuPayments/tuPayment.dto';

/** 27.12.2026 in Kyiv: contracts entered before it count as concluded without a signing date. */
const SIGNED_BY_DATE_FROM = new Date('2026-12-26T22:00:00Z');

/** «Договір укладено» (2026-12-27): once its signing date is entered, not when it is made up. */
export const isContractSigned = (contract: { signedDate?: Date | null; createdAt: Date }) =>
  !!contract.signedDate || contract.createdAt < SIGNED_BY_DATE_FROM;

/** The invoice for the TU the customer was given: a new or a remade one is another. */
export type HandedInvoice = { paymentId?: Types.ObjectId | null; issuedAt?: Date | null };

const sameInvoice = (a: HandedInvoice, b: HandedInvoice) =>
  String(a.paymentId ?? '') === String(b.paymentId ?? '') &&
  (a.issuedAt?.getTime() ?? 0) === (b.issuedAt?.getTime() ?? 0);

/**
 * What waits for the customer to read (2026-12-27): the last contract in force, not concluded
 * yet, with the invoice for the TU formed or scanned; a standard connection has no such invoice.
 * Null — nothing to hand over. A mark made for another invoice no longer counts.
 */
export function handoverState(
  contracts: ContractRecord[],
  payments: TuPaymentRecord[],
  tu: Pick<TechnicalConditionsRecord, '_id' | 'connectionType'> | null,
): { dto: HandoverDto; invoice: HandedInvoice } | null {
  const inForce = contracts
    .filter((contract) => !contract.cancellation)
    .sort(
      (a, b) =>
        a.contractDate.getTime() - b.contractDate.getTime() ||
        a.createdAt.getTime() - b.createdAt.getTime(),
    );
  const contract = inForce.at(-1);
  if (!tu || !contract || inForce.some(isContractSigned)) return null;
  let invoice: HandedInvoice = {};
  let earliest = contract.contractDate;
  if (tu.connectionType !== 'STANDARD') {
    const payment = payments.find((row) => row.technicalConditionsId.equals(tu._id));
    if (!payment || (!payment.issue && !payment.invoiceScan)) return null;
    invoice = { paymentId: payment._id, issuedAt: payment.issue?.issuedAt ?? null };
    if (payment.invoiceDate > earliest) earliest = payment.invoiceDate;
  }
  const mark =
    contract.handover && sameInvoice(contract.handover, invoice) ? contract.handover : null;
  return {
    dto: {
      contractId: String(contract._id),
      contractVersion: contract.version,
      withInvoice: tu.connectionType !== 'STANDARD',
      earliest: toIsoDate(earliest),
      date: mark ? toIsoDate(mark.date) : null,
      email: mark?.email ?? null,
    },
    invoice,
  };
}
