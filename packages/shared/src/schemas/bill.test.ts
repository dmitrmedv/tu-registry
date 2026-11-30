import { describe, expect, it } from 'vitest';
import { billTotals } from './bill';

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
