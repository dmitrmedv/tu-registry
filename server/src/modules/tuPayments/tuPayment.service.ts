import {
  type AuditAction,
  entersTuInvoices,
  formatHryvnias,
  formatMonth,
  fromKopecks,
  type SaveTuPaymentData,
  toKopecks,
} from '@tu-registry/shared';
import mongoose, { type ClientSession } from 'mongoose';
import { ApiError } from '../../utils/ApiError';
import { inTransaction, isDuplicateKey } from '../../utils/db';
import { fromIsoDate, toIsoDate } from '../../utils/kyivDate';
import type { Actor } from '../applications/application.access';
import type { ApplicationDocument } from '../applications/application.dto';
import { loadEditableApplication } from '../applications/application.edit.service';
import { type FieldChange, recordDocumentChange } from '../applications/applicationChange.service';
import { type RequestContext, recordAccessDenied, recordAudit } from '../audit/audit.service';
import { issueOutdated, makeIssue, noSupplier } from '../bills/billIssue';
import { assertDocumentDate, fieldError, regNumberOf } from '../documents/document.rules';
import { loadChangeable, loadDocument } from '../documents/document.service';
import { issueNextBillNumber } from '../numbering/numbering.service';
import { deleteStoredFile } from '../scans/scan.storage';
import { priceProtocolInForce } from '../priceProtocols/priceProtocol.service';
import { loadSupplierDetails } from '../supplier/supplier.service';
import { priceDateOf } from '../technicalConditions/technicalConditions.price';
import {
  TECHNICAL_CONDITIONS,
  type TechnicalConditionsRecord,
  technicalConditionsDto,
} from '../technicalConditions/technicalConditions.service';
import { paymentFiles, type TuPaymentRecord } from './tuPayment.dto';
import { tuIssueInput } from './tuPayment.issue';
import { TuPayment } from './tuPayment.model';

const ALREADY_ENTERED = 'Рахунок до цих технічних умов уже внесено. Оновіть сторінку.';
/**
 * A standard connection's cost covers its TU (2026-11-29): no payment for them is entered. One
 * entered before stays and may be changed.
 */
const STANDARD_HAS_NO_PAYMENT =
  'Для стандартного приєднання оплата за ТУ не вноситься: її вартість входить у вартість приєднання за договором.';
export const paymentConflict = () =>
  new ApiError(
    409,
    'VERSION_CONFLICT',
    'Оплату щойно змінив інший користувач. Завантажте актуальні дані й повторіть зміни.',
  );
export const paymentNotFound = () => ApiError.notFound('Рахунок не знайдено');
const contractNumberTaken = (contractNumber: number | null) => {
  const message = `Договір № ${contractNumber} уже є в цьому управлінні`;
  return new ApiError(409, 'CONFLICT', message, {
    formErrors: [],
    fieldErrors: { contractNumber: [message] },
  });
};
/** E11000 on the contract number, or on the payment of these TU (two users at once). */
const isContractNumberTaken = (error: unknown) =>
  isDuplicateKey(error) && 'contractNumber' in (error.keyPattern ?? {});

/** The invoice, its contract and their files are the registrar's or an admin's (2026-12-22). */
export async function assertEntersInvoices(
  applicationId: string,
  actor: Actor,
  context: RequestContext,
) {
  if (entersTuInvoices(actor.role)) return;
  await recordAccessDenied(actor.id, { applicationId, required: 'TU_INVOICE' }, context);
  throw ApiError.forbidden('Рахунок за ТУ вносить і формує користувач або адміністратор');
}

/** The application and its valid technical conditions, both open to changes by `actor`. */
export async function loadPaymentTarget(applicationId: string, tuId: string, actor: Actor) {
  const app = await loadEditableApplication(applicationId, actor);
  return { app, tu: await loadChangeable(TECHNICAL_CONDITIONS, app, tuId) };
}

export function findPayment(tu: TechnicalConditionsRecord) {
  return TuPayment.findOne({ technicalConditionsId: tu._id }).lean<TuPaymentRecord>();
}

/**
 * Journals a change of the payment in the application's «Історія змін» and in the audit (our
 * own numbers only: the payer's name goes to the history, never to the audit).
 */
export async function auditPayment(
  action: AuditAction,
  actor: Actor,
  app: ApplicationDocument,
  tu: TechnicalConditionsRecord,
  payment: Pick<TuPaymentRecord, '_id' | 'invoiceNumber'>,
  context: RequestContext,
  extra: { changes?: FieldChange[] } & Record<string, unknown> = {},
  session?: ClientSession,
) {
  await recordDocumentChange(
    {
      applicationId: app._id,
      actorId: actor.id,
      action,
      document: { kind: 'TU_PAYMENT', id: payment._id, number: payment.invoiceNumber },
      changes: extra.changes,
    },
    session,
  );
  await recordAudit(
    {
      action,
      actor: actor.id,
      entityType: 'TuPayment',
      entityId: payment._id,
      details: {
        applicationId: String(app._id),
        regNumber: await regNumberOf(app),
        tuNumber: tu.tuNumber,
        invoiceNumber: payment.invoiceNumber,
        ...extra,
        ...(extra.changes && {
          changes: extra.changes.map((change) =>
            change.field === 'payer' ? { field: change.field } : change,
          ),
        }),
      },
    },
    context,
    session,
  );
}

/** What the invoice's own step holds; the payment and the act are entered after it. */
const INVOICE_FIELDS = [
  'invoiceNumber',
  'invoiceDate',
  'amount',
  'contractNumber',
  'contractDate',
  'payer',
];

const DATE_FIELDS = [
  ['invoiceDate', 'Дата рахунку'],
  ['paidDate', 'Дата оплати'],
  ['contractDate', 'Дата договору'],
] as const;

/**
 * The number the form offers for the payment's contract: the department's largest + 1
 * (agreed 2026-11-20). The payment's own number when it has one.
 */
export async function nextContractNumber(applicationId: string, tuId: string, actor: Actor) {
  const { app, tu } = await loadPaymentTarget(applicationId, tuId, actor);
  const own = (await findPayment(tu))?.contractNumber;
  if (own) return { contractNumber: own };
  const last = await TuPayment.findOne({
    department: app.department,
    // The index's own condition, so the query can use it.
    contractNumber: mongoose.trusted({ $gte: 1 }),
  })
    .sort({ contractNumber: -1 })
    .select('contractNumber')
    .lean<{ contractNumber: number }>();
  return { contractNumber: (last?.contractNumber ?? 0) + 1 };
}

/**
 * Not before the month of the registration. A coming month is allowed: the act may be planned
 * for accounting ahead (agreed 2026-11-19).
 */
function assertTransferMonth(app: ApplicationDocument, month: string) {
  const regMonth = toIsoDate(app.regDate).slice(0, 7);
  if (month < regMonth) {
    throw fieldError(
      'actTransferMonth',
      `Місяць передачі не може бути раніше місяця реєстрації заяви (${formatMonth(regMonth)})`,
    );
  }
}

/**
 * Adds the payment (no `version`) or changes the one the user saw. Every date lies between
 * the registration and today; their order is checked by the shared schema.
 */
export async function saveTuPayment(
  applicationId: string,
  tuId: string,
  input: SaveTuPaymentData,
  actor: Actor,
  context: RequestContext,
) {
  const { app, tu } = await loadPaymentTarget(applicationId, tuId, actor);
  // The sum is the price of the conditions by the price protocol (2026-12-21), whatever is sent;
  // older sets without one keep the sum typed.
  if (tu.price) input = { ...input, amount: fromKopecks(tu.price.amountKopecks) };
  // The customer named as the payer is no third party: the bill follows the conditions.
  if (input.payer === tu.customer) input = { ...input, payer: null };
  for (const [field, label] of DATE_FIELDS) {
    const value = input[field];
    // The customer pays on any day, a day off too (2026-12-22), as for the connection's bills.
    if (value) {
      await assertDocumentDate(app, field, value, label, { anyDay: field === 'paidDate' });
    }
  }
  if (input.actTransferMonth) assertTransferMonth(app, input.actTransferMonth);
  const values = {
    invoiceDate: fromIsoDate(input.invoiceDate),
    amountKopecks: toKopecks(input.amount),
    paidDate: input.paidDate ? fromIsoDate(input.paidDate) : null,
    paidAmountKopecks: input.paidAmount === null ? null : toKopecks(input.paidAmount),
    actTransferMonth: input.actTransferMonth,
    contractNumber: input.contractNumber,
    contractDate: input.contractDate ? fromIsoDate(input.contractDate) : null,
    payer: input.payer,
  };
  const current = await findPayment(tu);

  if (input.version === undefined) {
    if (current) throw new ApiError(409, 'PAYMENT_EXISTS', ALREADY_ENTERED);
    // The ВТВ sets the price; the invoice is someone else's (2026-12-21).
    await assertEntersInvoices(applicationId, actor, context);
    if (tu.connectionType === 'STANDARD') {
      throw new ApiError(409, 'STANDARD_CONNECTION', STANDARD_HAS_NO_PAYMENT);
    }
    // The sum comes from the price protocol (2026-12-21): its item is chosen first.
    if (!tu.price && (await priceProtocolInForce(priceDateOf(tu.preparedDate)))) {
      throw new ApiError(
        409,
        'NO_TU_PRICE',
        'Вартість ТУ ще не визначено: пункт протоколу цін обирає інженер («Вартість ТУ»).',
      );
    }
    let created;
    try {
      // An empty number: the next of the registry's numbering, in the invoice's year — in the
      // transaction, so a failed save gives the number back (2026-12-20).
      created = await inTransaction(async (session) => {
        const invoiceNumber =
          input.invoiceNumber ??
          String(await issueNextBillNumber(Number(input.invoiceDate.slice(0, 4)), session));
        const [row] = await TuPayment.create(
          [
            {
              ...values,
              invoiceNumber,
              technicalConditionsId: tu._id,
              applicationId: app._id,
              department: app.department,
              createdBy: actor.id,
            },
          ],
          { session },
        );
        return row!;
      });
    } catch (error) {
      if (isContractNumberTaken(error)) throw contractNumberTaken(input.contractNumber);
      // Two users entering at once: the unique index lets one through.
      if (isDuplicateKey(error)) throw new ApiError(409, 'PAYMENT_EXISTS', ALREADY_ENTERED);
      throw error;
    }
    await auditPayment('TU_PAYMENT_CREATED', actor, app, tu, created, context, {
      invoiceDate: input.invoiceDate,
      amount: formatHryvnias(input.amount),
      ...(input.contractNumber !== null && { contractNumber: input.contractNumber }),
    });
    return technicalConditionsDto(app, tuId);
  }

  if (!current) throw paymentNotFound();
  if (input.version !== current.version) throw paymentConflict();
  const invoiceNumber = input.invoiceNumber ?? current.invoiceNumber;
  // The bill made by the registry is printed with its number and date: they stay (2026-12-20).
  if (current.issue) {
    const locked = `Рахунок № ${current.invoiceNumber} сформовано: його № і дату не змінюють.`;
    if (invoiceNumber !== current.invoiceNumber) throw fieldError('invoiceNumber', locked);
    if (input.invoiceDate !== toIsoDate(current.invoiceDate)) {
      throw fieldError('invoiceDate', locked);
    }
  }
  const shown = {
    invoiceNumber: current.invoiceNumber,
    invoiceDate: toIsoDate(current.invoiceDate),
    amount: formatHryvnias(fromKopecks(current.amountKopecks)),
    paidDate: current.paidDate ? toIsoDate(current.paidDate) : null,
    paidAmount: current.paidAmountKopecks
      ? formatHryvnias(fromKopecks(current.paidAmountKopecks))
      : null,
    actTransferMonth: current.actTransferMonth,
    contractNumber: current.contractNumber ?? null,
    contractDate: current.contractDate ? toIsoDate(current.contractDate) : null,
    payer: current.payer ?? null,
  };
  const wanted = {
    ...input,
    invoiceNumber,
    amount: formatHryvnias(input.amount),
    paidAmount: input.paidAmount === null ? null : formatHryvnias(input.paidAmount),
  };
  const changes = (Object.keys(shown) as (keyof typeof shown)[])
    .filter((field) => shown[field] !== wanted[field])
    .map((field) => ({ field, from: shown[field], to: wanted[field] }));
  if (changes.length === 0) return technicalConditionsDto(app, tuId);
  if (changes.some(({ field }) => INVOICE_FIELDS.includes(field))) {
    await assertEntersInvoices(applicationId, actor, context);
  }

  try {
    const { matchedCount } = await TuPayment.updateOne(
      { _id: current._id, version: current.version },
      { $set: { ...values, invoiceNumber, updatedBy: actor.id }, $inc: { version: 1 } },
    );
    if (matchedCount === 0) throw paymentConflict();
  } catch (error) {
    if (isContractNumberTaken(error)) throw contractNumberTaken(input.contractNumber);
    throw error;
  }
  await auditPayment(
    'TU_PAYMENT_UPDATED',
    actor,
    app,
    tu,
    { _id: current._id, invoiceNumber },
    context,
    { changes },
  );
  return technicalConditionsDto(app, tuId);
}

/**
 * «Сформувати рахунок» for the payment (agreed 2026-12-20): the bill on payment with the NBU
 * QR code, under the payment's number and date (given by the registry or the accounts
 * department). Its text — sum, the customer and address as in the conditions, the contract,
 * the supplier's details, the purpose also in the QR code — is kept as made: printing it again
 * gives the same bill. When the payment or the conditions changed since and the bill says other
 * (`issueOutdated`), it is made again with the changes, under the same number and date.
 */
export async function issueTuPayment(
  applicationId: string,
  tuId: string,
  actor: Actor,
  context: RequestContext,
) {
  const { app, tu } = await loadPaymentTarget(applicationId, tuId, actor);
  await assertEntersInvoices(applicationId, actor, context);
  const current = await findPayment(tu);
  if (!current) throw paymentNotFound();
  const input = tuIssueInput(current, tu, app);
  if (current.issue && !issueOutdated(current.issue, input)) {
    return technicalConditionsDto(app, tuId);
  }
  const supplier = await loadSupplierDetails();
  if (!supplier) throw noSupplier();
  const issue = await makeIssue({ ...input, supplier, seq: null, actorId: actor.id });
  await inTransaction(async (session) => {
    const { matchedCount } = await TuPayment.updateOne(
      { _id: current._id, version: current.version },
      { $set: { issue, updatedBy: actor.id }, $inc: { version: 1 } },
      { session },
    );
    if (matchedCount === 0) throw paymentConflict();
    await auditPayment(
      'TU_PAYMENT_FORMED',
      actor,
      app,
      tu,
      current,
      context,
      {
        changes: [
          {
            field: 'issue',
            from: current.issue ? 'сформовано' : null,
            to: current.issue ? 'сформовано заново зі змінами' : 'сформовано',
          },
        ],
      },
      session,
    );
  });
  return technicalConditionsDto(app, tuId);
}

/**
 * Removes the payment with its files for good; the audit keeps the invoice number. An admin —
 * any, also of cancelled technical conditions (a mistake is a mistake); a registrar — one not
 * paid yet, of valid conditions: an invoice made with a wrong number or date is deleted and made
 * anew (2026-12-22).
 */
export async function deleteTuPayment(
  applicationId: string,
  tuId: string,
  version: number,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  await assertEntersInvoices(applicationId, actor, context);
  const isAdmin = actor.role === 'ADMIN';
  const tu = isAdmin
    ? await loadDocument(TECHNICAL_CONDITIONS, app, tuId)
    : await loadChangeable(TECHNICAL_CONDITIONS, app, tuId);
  const current = await findPayment(tu);
  if (!current) throw paymentNotFound();
  if (version !== current.version) throw paymentConflict();
  if (!isAdmin && (current.paidDate || current.paidAmountKopecks)) {
    await recordAccessDenied(actor.id, { applicationId, required: 'ADMIN' }, context);
    throw ApiError.forbidden('Сплачений рахунок видаляє лише адміністратор');
  }
  await inTransaction(async (session) => {
    const { deletedCount } = await TuPayment.deleteOne({ _id: current._id, version }, { session });
    if (deletedCount === 0) throw paymentConflict();
    await auditPayment('TU_PAYMENT_DELETED', actor, app, tu, current, context, {}, session);
  });
  // After the commit: a failed deletion must not lose the files of a payment still in place.
  await Promise.all(
    paymentFiles([current]).map(({ fileId, type }) => deleteStoredFile(fileId, type)),
  );
  return technicalConditionsDto(app, tuId);
}
