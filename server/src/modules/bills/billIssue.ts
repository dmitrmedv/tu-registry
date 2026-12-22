import {
  type BillIssueDto,
  billTotals,
  fitPaymentPurpose,
  formatHryvnias,
  fromKopecks,
  shortName,
  type SupplierDetails,
  toKopecks,
} from '@tu-registry/shared';
import { Types } from 'mongoose';
import { ApiError } from '../../utils/ApiError';
import { clock } from '../../utils/clock';
import { toIsoDate } from '../../utils/kyivDate';
import { findUserSummaries } from '../users/user.service';

/**
 * A bill on payment the registry made (agreed 2026-12-20) — of a line of «Рахунок», or of the
 * payment for the technical conditions: what its printed form and QR code say, kept as made.
 */
export type BillIssueRecord = {
  year: number;
  seq?: number | null;
  amountKopecks: number;
  vatKopecks: number;
  service: string;
  buyer: string;
  contractNumber?: string | null;
  purpose: string;
  supplier: SupplierDetails;
  issuedBy: Types.ObjectId;
  issuedByName: string;
  issuedAt: Date;
};

export const noSupplier = () =>
  new ApiError(
    409,
    'NO_SUPPLIER',
    'Реквізити постачальника не внесено: їх вносить адміністратор у розділі «Реквізити».',
  );

/** «18.12.2026». */
export const ddmmyyyy = (iso: string) => iso.split('-').reverse().join('.');

/** The kept bill in API shape, under the number and date it was made with. */
export const issueDto = (number: string, date: string, issue: BillIssueRecord): BillIssueDto => ({
  number,
  date,
  amount: fromKopecks(issue.amountKopecks),
  vat: fromKopecks(issue.vatKopecks),
  service: issue.service,
  buyer: issue.buyer,
  contractNumber: issue.contractNumber ?? null,
  purpose: issue.purpose,
  supplier: {
    name: issue.supplier.name,
    iban: issue.supplier.iban,
    bank: issue.supplier.bank,
    edrpou: issue.supplier.edrpou,
    taxNumber: issue.supplier.taxNumber,
    address: issue.supplier.address,
  },
  issuedBy: issue.issuedByName,
  issuedAt: issue.issuedAt.toISOString(),
});

export type IssueInput = {
  number: string;
  date: Date;
  amount: number;
  subject: string;
  buyer: string;
  address: string;
  contractNumber: string | null;
  supplier: SupplierDetails;
  purposeHead?: string;
};

/**
 * What the bill says. `subject` — what is paid for, after «за»: «нестандартне приєднання до
 * газових мереж (врізання)». The sum is with VAT (20% of it taken out). The purpose — the same
 * text in the bill and its QR code — is `purposeHead` (by default «Оплата за рах. № … за …,
 * дог. № …, у т.ч. ПДВ …»), the buyer and the address, within what a bank takes
 * (`fitPaymentPurpose`: the address written short, then the buyer's name cut).
 */
export function issueText(input: IssueInput) {
  const totals = billTotals([{ amount: input.amount }]);
  const purpose = fitPaymentPurpose(
    {
      recipient: input.supplier.name,
      iban: input.supplier.iban,
      amount: totals.total,
      code: input.supplier.edrpou,
    },
    {
      head:
        input.purposeHead ??
        [
          `Оплата за рах. № ${input.number} від ${ddmmyyyy(toIsoDate(input.date))} за ${input.subject}`,
          input.contractNumber ? `дог. № ${input.contractNumber}` : null,
          `у т.ч. ПДВ ${formatHryvnias(totals.vat)}`,
        ]
          .filter(Boolean)
          .join(', '),
      buyer: input.buyer,
      address: input.address,
    },
  );
  return {
    amountKopecks: toKopecks(totals.total),
    vatKopecks: toKopecks(totals.vat),
    service: `Сплата за ${input.subject} за адресою: ${input.address}`,
    buyer: input.buyer,
    contractNumber: input.contractNumber,
    purpose,
  };
}

/**
 * The bill made says other than its data would now (2026-12-20): a sum, the buyer, the address,
 * the contract or the conditions changed since. Measured with the supplier's details it was made
 * with: a change of those alone does not age the bills made.
 */
export function issueOutdated(issue: BillIssueRecord, input: Omit<IssueInput, 'supplier'>) {
  let now: ReturnType<typeof issueText>;
  try {
    now = issueText({ ...input, supplier: issue.supplier });
  } catch {
    return true;
  }
  return (
    now.amountKopecks !== issue.amountKopecks ||
    now.service !== issue.service ||
    now.buyer !== issue.buyer ||
    (now.contractNumber ?? null) !== (issue.contractNumber ?? null) ||
    now.purpose !== issue.purpose
  );
}

/** The bill as made now, by `actorId`. */
export async function makeIssue(
  input: IssueInput & { seq: number | null; actorId: string },
): Promise<BillIssueRecord> {
  const names = await findUserSummaries([input.actorId]);
  return {
    year: input.date.getUTCFullYear(),
    ...(input.seq !== null && { seq: input.seq }),
    ...issueText(input),
    supplier: input.supplier,
    issuedBy: new Types.ObjectId(input.actorId),
    issuedByName: shortName(names.get(input.actorId)?.fullName ?? '—'),
    issuedAt: clock.now(),
  };
}
