import { z } from 'zod';
import { AGREEMENT_KINDS, type AgreementKind } from '../enums';
import { INVOICE_AGREEMENT_MAX } from './invoice';
import { agreementSignerSchema, type AgreementSigner } from './signer';
import { amountField, fromKopecks, toKopecks } from '../money';

/**
 * «Додаткова угода» (agreed 2026-11-27): an additional agreement to a contract on a calculation
 * («Розрахунок»): its number (1, then +1), date (by default the calculation's), the cost of the
 * connection (by default the calculation's total) and the term of the connection (none by
 * default). The customer's party and details go into its Word document as typed.
 */
export const AGREEMENT_PARTY_MAX = 1000;
export const AGREEMENT_PAYER_MAX = 300;
export const AGREEMENT_DETAILS_MAX = 2000;

const blankToNull = (value: unknown) =>
  value === undefined || (typeof value === 'string' && value.trim() === '') ? null : value;
const objectId = (message: string) => z.string(message).regex(/^[a-f\d]{24}$/i, message);
const optionalText = (max: number, message: string) =>
  z.preprocess(blankToNull, z.string().trim().max(max, message).nullable()).default(null);

const fields = {
  contractId: objectId('Оберіть договір'),
  /** The calculation it is made on: a valid «Розрахунок» of the application. */
  invoiceId: objectId('Оберіть розрахунок'),
  agreementNumber: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() !== '' ? Number(value) : value),
    z
      .number('Вкажіть № додаткової угоди')
      .int('№ додаткової угоди — ціле число')
      .min(1, '№ додаткової угоди — від 1')
      .max(INVOICE_AGREEMENT_MAX, `№ додаткової угоди — до ${INVOICE_AGREEMENT_MAX}`),
  ),
  agreementDate: z.iso.date('Вкажіть дату додаткової угоди'),
  amount: amountField,
  /** «у строк до …»: empty by default (2026-11-27). */
  term: z.preprocess(blankToNull, z.iso.date('Вкажіть коректну дату').nullable()).default(null),
  /** «… (далі - Замовник) що є платником …, в особі …, діючої на підставі …». */
  customerParty: optionalText(AGREEMENT_PARTY_MAX, `Не більше ${AGREEMENT_PARTY_MAX} символів`),
  /** The operator's signer as signed: by default the contract's department's (2026-11-27). */
  signer: agreementSignerSchema.default({
    person: null,
    basis: null,
    position: null,
    name: null,
    city: null,
  }),
  /** The customer's address, bank details and signatories, line by line. */
  customerDetails: optionalText(
    AGREEMENT_DETAILS_MAX,
    `Не більше ${AGREEMENT_DETAILS_MAX} символів`,
  ),
  /**
   * A tripartite agreement's payer (2026-11-29): who pays for the connection instead of the
   * customer — its name, «в особі …» and its details, as the customer's.
   */
  payer: optionalText(AGREEMENT_PAYER_MAX, `Не більше ${AGREEMENT_PAYER_MAX} символів`),
  payerParty: optionalText(AGREEMENT_PARTY_MAX, `Не більше ${AGREEMENT_PARTY_MAX} символів`),
  payerDetails: optionalText(AGREEMENT_DETAILS_MAX, `Не більше ${AGREEMENT_DETAILS_MAX} символів`),
};

/** The kind is chosen before the agreement is made and stays (2026-11-29). */
const kindField = z.enum(AGREEMENT_KINDS, 'Оберіть вид додаткової угоди').default('REGULAR');

const termAfterDate = (
  data: { agreementDate: string; term: string | null },
  ctx: z.RefinementCtx,
) => {
  if (data.term && data.term < data.agreementDate) {
    ctx.addIssue({
      code: 'custom',
      path: ['term'],
      message: 'Строк не може бути раніше дати додаткової угоди',
    });
  }
};

export const createAgreementSchema = z
  .object({ ...fields, kind: kindField })
  .strict()
  .superRefine(termAfterDate);
/** The kind is not changed: the server checks the payer against the agreement's own. */
export const updateAgreementSchema = z
  .object({ ...fields, version: z.number('Відсутня версія документа').int().min(1) })
  .strict()
  .superRefine(termAfterDate);

export type CreateAgreementInput = z.input<typeof createAgreementSchema>;
export type CreateAgreementData = z.output<typeof createAgreementSchema>;
export type UpdateAgreementInput = z.input<typeof updateAgreementSchema>;
export type UpdateAgreementData = z.output<typeof updateAgreementSchema>;

type Person = { id: string; fullName: string };

export type AgreementDto = {
  id: string;
  applicationId: string;
  contractId: string;
  invoiceId: string;
  kind: AgreementKind;
  agreementNumber: number;
  agreementDate: string;
  amount: number;
  term: string | null;
  customerParty: string | null;
  customerDetails: string | null;
  /** A tripartite agreement's payer; none in an ordinary one. */
  payer: string | null;
  payerParty: string | null;
  payerDetails: string | null;
  signer: AgreementSigner;
  cancellation: { reason: string; at: string; by: Person } | null;
  createdBy: Person;
  createdAt: string;
  version: number;
};

type AgreementCost = Pick<AgreementDto, 'contractId' | 'agreementNumber' | 'amount'> & {
  id?: string;
  kind?: AgreementKind;
};

/**
 * «Загальна вартість будівництва» (agreed 2026-11-29): when the construction is split into
 * queues, each later agreement (№ 2 and on) states its own cost and the whole so far — its own
 * and the earlier valid ordinary agreements' of the same contract.
 */
export function constructionTotal(
  agreement: AgreementCost,
  agreements: (AgreementCost & { id: string; cancellation: unknown })[],
) {
  const earlier = agreements.filter(
    (other) =>
      other.id !== agreement.id &&
      other.contractId === agreement.contractId &&
      // A tripartite one restates an ordinary one's cost for its payer (2026-11-29).
      other.kind !== 'TRIPARTITE' &&
      !other.cancellation &&
      other.agreementNumber < agreement.agreementNumber,
  );
  return fromKopecks(
    earlier.reduce((sum, other) => sum + toKopecks(other.amount), toKopecks(agreement.amount)),
  );
}
