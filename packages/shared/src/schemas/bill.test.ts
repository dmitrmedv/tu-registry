import { describe, expect, it } from 'vitest';
import { billLineSchema, billTotals, invoiceBillSums, standardTerm } from './bill';

describe('billTotals', () => {
  it('takes the 20% VAT out of the sums, which include it', () => {
    expect(billTotals([{ amount: 1000 }, { amount: 200 }])).toEqual({
      net: 1000,
      vat: 200,
      total: 1200,
    });
    expect(billTotals([{ amount: 6802252.8 }])).toEqual({
      net: 5668544,
      vat: 1133708.8,
      total: 6802252.8,
    });
  });

  it('rounds the VAT to the kopeck; without VAT is what is left', () => {
    expect(billTotals([{ amount: 1280.5 }])).toEqual({ net: 1067.08, vat: 213.42, total: 1280.5 });
    expect(billTotals([])).toEqual({ net: 0, vat: 0, total: 0 });
  });
});

describe('standardTerm', () => {
  it('runs 90 calendar days from the day after the whole cost is paid (2026-12-01)', () => {
    const paid = [{ amount: 24000, date: '2026-12-01' }];
    expect(standardTerm(24000, paid, '2026-12-01')).toEqual({
      dueDate: '2027-03-01',
      daysLeft: 90,
    });
    expect(standardTerm(24000, paid, '2027-03-01')?.daysLeft).toBe(0);
    expect(standardTerm(24000, paid, '2027-03-04')?.daysLeft).toBe(-3);
    // More than the cost counts as paid.
    expect(
      standardTerm(24000, [{ amount: 24000.01, date: '2026-12-01' }], '2026-12-01'),
    ).not.toBeNull();
  });

  it('paid in parts: from the payment that brings the sum up to the cost', () => {
    const parts = [
      { amount: 4000, date: '2026-11-20' },
      { amount: 10000, date: '2026-11-10' },
      { amount: 10000, date: '2026-11-25' },
    ];
    expect(standardTerm(24000, parts, '2026-12-01')?.dueDate).toBe('2027-02-23');
    expect(standardTerm(24000, parts.slice(0, 2), '2026-12-01')).toBeNull();
  });

  it('has none until the whole cost is paid on a date', () => {
    const today = '2026-12-01';
    expect(standardTerm(24000, [{ amount: 23999.99, date: today }], today)).toBeNull();
    expect(standardTerm(24000, [{ amount: 24000, date: null }], today)).toBeNull();
    expect(standardTerm(null, [{ amount: 24000, date: today }], today)).toBeNull();
    expect(standardTerm(24000, undefined, today)).toBeNull();
  });
});

describe('billLineSchema', () => {
  it('takes several payments, each with its sum and date', () => {
    const line = billLineSchema.parse({
      key: 'STANDARD',
      billDate: '2026-11-02',
      payments: [
        { amount: '10 000,00', date: '2026-11-03' },
        { id: 'a'.repeat(24), amount: 10000, date: '2026-11-20' },
      ],
    });
    expect(line.payments).toEqual([
      { id: null, amount: 10000, date: '2026-11-03' },
      { id: 'a'.repeat(24), amount: 10000, date: '2026-11-20' },
    ]);
  });

  it('refuses a payment without a sum or date, or before the bill', () => {
    const result = billLineSchema.safeParse({
      key: 'STANDARD',
      billDate: '2026-11-02',
      payments: [
        { amount: '', date: '2026-11-03' },
        { amount: 100, date: '' },
      ],
    });
    expect(result.success).toBe(false);
    expect(result.error!.issues.map((issue) => [issue.path.join('.'), issue.message])).toEqual([
      ['payments.0.amount', 'Вкажіть суму числом'],
      ['payments.1.date', 'Вкажіть дату оплати'],
    ]);
    const early = billLineSchema.safeParse({
      key: 'STANDARD',
      billDate: '2026-11-02',
      payments: [{ amount: 100, date: '2026-11-01' }],
    });
    expect(early.error!.issues.map((issue) => [issue.path.join('.'), issue.message])).toEqual([
      ['payments.0.date', 'Дата оплати не може бути раніше дати рахунку'],
    ]);
  });
});

describe('invoiceBillSums', () => {
  it('is a standard calculation’s one sum as the one line (2026-12-01)', () => {
    const works = [
      { group: 'CONSTRUCTION' as const, name: 'Вартість стандартного приєднання', amount: 18450.6 },
    ];
    expect(invoiceBillSums({ standard: true, works })).toEqual([
      { key: 'STANDARD', amount: 18450.6 },
    ]);
    expect(invoiceBillSums({ standard: false, works })).toEqual([
      { key: 'CONSTRUCTION', amount: 18450.6 },
    ]);
  });
});
