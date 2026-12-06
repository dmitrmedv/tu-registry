import { describe, expect, it } from 'vitest';
import { formatContractNumber, parseContractNumber, saveContractSchema } from './contract';

describe('contract number', () => {
  it('writes the sequence and «Р» for a reconstruction, without the department code', () => {
    expect(formatContractNumber(125, false)).toBe('125');
    expect(formatContractNumber(126, true)).toBe('126-Р');
  });

  it('reads back numbers in our format only', () => {
    expect(parseContractNumber(' 126-Р ')).toEqual({ sequence: 126, reconstruction: true });
    expect(parseContractNumber('6513')).toEqual({ sequence: 6513, reconstruction: false });
    // The old format with the department code is no longer ours.
    expect(parseContractNumber('125-15')).toBeNull();
    expect(parseContractNumber('125/15')).toBeNull();
    expect(parseContractNumber('Д-7')).toBeNull();
  });
});

describe('saveContractSchema', () => {
  const valid = {
    contractNumber: ' 125-15 ',
    contractDate: '2026-11-10',
    department: 'ODESA',
    customer: 'Франко Іван Якович',
    address: 'м. Одеса, вул. Лесі Українки, 34',
  };

  it('trims the text and makes the empty optional fields null', () => {
    expect(
      saveContractSchema.parse({ ...valid, signedDate: '', representative: ' ', comment: '' }),
    ).toEqual({
      ...valid,
      contractNumber: '125-15',
      signedDate: null,
      representative: null,
      comment: null,
    });
  });

  it('does not let the contract be signed before its date', () => {
    const result = saveContractSchema.safeParse({ ...valid, signedDate: '2026-11-09' });
    expect(result.error?.issues[0]?.path).toEqual(['signedDate']);
  });

  it.each(['contractNumber', 'contractDate', 'customer', 'address'])('requires %s', (field) => {
    const result = saveContractSchema.safeParse({ ...valid, [field]: '' });
    expect(result.error?.issues[0]?.path).toEqual([field]);
  });

  it('refuses fields it does not know', () => {
    expect(saveContractSchema.safeParse({ ...valid, sequence: 1 }).success).toBe(false);
  });

  it('takes the TU’s long address, on one line (2026-12-05)', () => {
    const long = `м. Одеса, ${'вул. Лесі Українки, 34; '.repeat(40)}`.trim();
    expect(long.length).toBeGreaterThan(600);
    expect(saveContractSchema.parse({ ...valid, address: long }).address).toBe(long);
    expect(
      saveContractSchema.parse({ ...valid, address: 'м. Одеса,\r\nвул. Лесі Українки, 34' })
        .address,
    ).toBe('м. Одеса, вул. Лесі Українки, 34');
  });
});
