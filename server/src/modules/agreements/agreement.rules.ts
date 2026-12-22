import type { ConnectionType } from '@tu-registry/shared';
import mongoose from 'mongoose';
import type { ApplicationDocument } from '../applications/application.dto';
import { fieldError } from '../documents/document.rules';
import { Invoice } from '../invoices/invoice.model';
import { Agreement } from './agreement.model';

/** «дод. угода № 2»: the agreement as the history names it. */
export const agreementText = (agreementNumber?: number | null) =>
  `дод. угода № ${agreementNumber ?? '—'}`;

/**
 * Queues of construction (2026-12-13): the subcontract and the fitters' external networks are
 * made to an additional agreement — the valid calculation of this application (`invoiceId`) with
 * a valid agreement. A standard connection has none. Returns the agreement's number, for the
 * journal; null for a standard connection.
 */
export async function assertAgreement(
  app: ApplicationDocument,
  connectionType: ConnectionType,
  invoiceId: string | null,
) {
  if (connectionType === 'STANDARD') {
    if (invoiceId) {
      throw fieldError('invoiceId', 'У стандартному приєднанні додаткових угод немає');
    }
    return null;
  }
  if (!invoiceId) throw fieldError('invoiceId', 'Оберіть додаткову угоду');
  const invoice = await Invoice.exists({
    _id: invoiceId,
    applicationId: app._id,
    cancellation: mongoose.trusted({ $exists: false }),
  });
  const agreement =
    invoice &&
    (await Agreement.findOne({ invoiceId, active: true })
      .select('agreementNumber')
      .lean<{ agreementNumber: number }>());
  if (!agreement) {
    throw fieldError('invoiceId', 'Додаткову угоду не знайдено або її скасовано');
  }
  return agreement.agreementNumber;
}

/** The agreement a calculation became, for the history: its own number. */
export async function calculationAgreementText(invoiceId: string | null) {
  if (!invoiceId) return null;
  const invoice = await Invoice.findById(invoiceId).select('agreementNumber').lean();
  return agreementText(invoice?.agreementNumber);
}
