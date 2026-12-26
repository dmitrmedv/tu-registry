import { describe, expect, it } from 'vitest';
import { saveTuPaymentSchema } from './tuPayment';

const invoice = { invoiceNumber: ' 125/Б ', invoiceDate: '2026-11-02', amount: '1 234,56' };

const errorsOf = (input: unknown) => {
  const result = saveTuPaymentSchema.safeParse(input);
  return result.success ? {} : result.error.flatten().fieldErrors;
};

describe('saveTuPaymentSchema', () => {
  it('takes an invoice alone; later dates are empty until known', () => {
    expect(saveTuPaymentSchema.parse(invoice)).toEqual({
      invoiceNumber: '125/Б',
      invoiceDate: '2026-11-02',
      amount: 1234.56,
      paidDate: null,
      paidAmount: null,
      actTransferMonth: null,
      contractNumber: null,
      contractDate: null,
      payer: null,
    });
    expect(
      saveTuPaymentSchema.parse({ ...invoice, paidDate: '', paidAmount: '', version: 2 }),
    ).toMatchObject({ paidDate: null, paidAmount: null, version: 2 });
  });

  it('takes the sum actually paid, after the bank’s rounding, only with the payment date', () => {
    expect(
      saveTuPaymentSchema.parse({ ...invoice, paidDate: '2026-11-03', paidAmount: '1 234,5' })
        .paidAmount,
    ).toBe(1234.5);
    expect(errorsOf({ ...invoice, paidAmount: '1234,50' }).paidAmount).toEqual([
      'Вкажіть і дату оплати',
    ]);
    expect(errorsOf({ ...invoice, paidDate: '2026-11-03', paidAmount: '0' }).paidAmount).toEqual([
      'Сума має бути більшою за нуль',
    ]);
  });

  it('takes the contract for the payment: the number only with its date', () => {
    expect(
      saveTuPaymentSchema.parse({ ...invoice, contractNumber: ' 7 ', contractDate: '2026-11-02' }),
    ).toMatchObject({ contractNumber: 7, contractDate: '2026-11-02' });
    // The number offered by the form, without a date: no contract, no number taken.
    expect(saveTuPaymentSchema.parse({ ...invoice, contractNumber: '7' }).contractNumber).toBe(
      null,
    );
    expect(errorsOf({ ...invoice, contractDate: '2026-11-02' }).contractNumber).toEqual([
      'Вкажіть номер договору',
    ]);
    expect(
      errorsOf({ ...invoice, contractNumber: '0', contractDate: '2026-11-02' }).contractNumber,
    ).toEqual(['Номер договору — від 1']);
    expect(
      errorsOf({ ...invoice, contractNumber: '7,5', contractDate: '2026-11-02' }).contractNumber,
    ).toHaveLength(1);
  });

  it('takes a third party as the payer; empty — the customer', () => {
    const payer = (value: unknown) => saveTuPaymentSchema.parse({ ...invoice, payer: value }).payer;
    expect(payer(' ТОВ «Платник» ')).toBe('ТОВ «Платник»');
    expect(payer('ТОВ\n«Платник»')).toBe('ТОВ «Платник»');
    expect(payer('  ')).toBe(null);
    expect(errorsOf({ ...invoice, payer: 'я'.repeat(301) }).payer).toEqual([
      'Не більше 300 символів',
    ]);
  });

  it('reads the amount as people type it: spaces, a comma, at most kopecks', () => {
    const amount = (value: unknown) =>
      saveTuPaymentSchema.parse({ ...invoice, amount: value }).amount;
    expect(amount('2 400')).toBe(2400);
    expect(amount(99.9)).toBe(99.9);
    expect(errorsOf({ ...invoice, amount: '10,555' }).amount).toEqual([
      'Не більше двох знаків після коми',
    ]);
    expect(errorsOf({ ...invoice, amount: '0' }).amount).toEqual(['Сума має бути більшою за нуль']);
    expect(errorsOf({ ...invoice, amount: 'сто' }).amount).toBeDefined();
  });

  it('keeps the dates in the order things happen', () => {
    expect(errorsOf({ ...invoice, paidDate: '2026-11-01' }).paidDate).toEqual([
      'Дата оплати не може бути раніше дати рахунку',
    ]);
    expect(errorsOf({ ...invoice, actTransferMonth: '2026-11' }).actTransferMonth).toEqual([
      'Спершу вкажіть дату оплати',
    ]);
    const withPaid = (month: string) =>
      errorsOf({ ...invoice, paidDate: '2026-11-04', actTransferMonth: month });
    expect(withPaid('2026-10').actTransferMonth).toEqual([
      'Місяць передачі не може бути раніше місяця оплати',
    ]);
    expect(withPaid('2026-13').actTransferMonth).toEqual(['Вкажіть місяць і рік']);
    expect(withPaid('2026-11')).toEqual({});
  });

  it('requires the date and sum, and nothing else; the number only on a change', () => {
    // A new invoice without a number is numbered by the registry (2026-12-20).
    expect(Object.keys(errorsOf({}))).toEqual(['invoiceDate', 'amount']);
    expect(Object.keys(errorsOf({ ...invoice, invoiceNumber: '', version: 1 }))).toEqual([
      'invoiceNumber',
    ]);
    expect(saveTuPaymentSchema.safeParse({ ...invoice, department: 'ODESA' }).success).toBe(false);
  });
});
