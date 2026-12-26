import { fromKopecks, fullAddress } from '@tu-registry/shared';
import { toIsoDate } from '../../utils/kyivDate';
import type { ApplicationDocument } from '../applications/application.dto';
import { ddmmyyyy, type IssueInput } from '../bills/billIssue';
import type { TechnicalConditionsRecord } from '../technicalConditions/technicalConditions.service';
import type { TuPaymentRecord } from './tuPayment.dto';

/** «09.01.26»: the date of the conditions in the purpose, short. */
const ddmmyy = (iso: string) => {
  const [year, month, day] = iso.split('-');
  return `${day}.${month}.${year!.slice(2)}`;
};

/**
 * What the bill for the technical conditions is made of (2026-12-20): the payment's number,
 * date, sum, contract and payer (the customer by default), the address as in the conditions. Also what a bill made
 * is checked against: when it says other, it is made again.
 */
export function tuIssueInput(
  payment: Pick<
    TuPaymentRecord,
    'invoiceNumber' | 'invoiceDate' | 'amountKopecks' | 'contractNumber' | 'payer'
  >,
  tu: Pick<TechnicalConditionsRecord, 'tuNumber' | 'preparedDate' | 'customer' | 'address'>,
  app: Pick<ApplicationDocument, 'settlement' | 'objectAddress'>,
): Omit<IssueInput, 'supplier'> {
  return {
    number: payment.invoiceNumber,
    date: payment.invoiceDate,
    amount: fromKopecks(payment.amountKopecks),
    subject: `видачу технічних умов${tu.tuNumber ? ` № ${tu.tuNumber}` : ''} на приєднання до газових мереж`,
    // A third party may pay for the customer (2026-12-23).
    buyer: payment.payer || tu.customer,
    address: tu.address || fullAddress(app.settlement ?? null, app.objectAddress),
    contractNumber: payment.contractNumber ? String(payment.contractNumber) : null,
    // As the accounts department writes it, short — a bank takes 255 characters (2026-12-20):
    // «рахунок № 1 від 18.12.2026, Підготовка ТУ № 19 від 09.01.26, замовник, адреса».
    purposeHead: [
      `рахунок № ${payment.invoiceNumber} від ${ddmmyyyy(toIsoDate(payment.invoiceDate))}`,
      [
        'Підготовка ТУ',
        tu.tuNumber && `№ ${tu.tuNumber}`,
        tu.preparedDate && `від ${ddmmyy(toIsoDate(tu.preparedDate))}`,
      ]
        .filter(Boolean)
        .join(' '),
    ].join(', '),
  };
}
