import { describe, expect, it } from 'vitest';
import {
  contractFormSchema,
  formatContractNumber,
  isNonStandardContract,
  parseContractNumber,
  saveContractSchema,
} from './contract';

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
      // A non-standard contract's (2026-12-16): none here.
      customerPerson: null,
      customerBasis: null,
      capacityLocation: null,
      connectionLocation: null,
      meteringLocation: null,
      projectDeveloper: null,
      meterInstaller: null,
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

describe('the non-standard connection’s contract (2026-12-16)', () => {
  const valid = {
    contractNumber: '6668',
    contractDate: '2026-09-14',
    department: 'ODESA',
    customer: 'Козлова Тетяна Володимирівна',
    address: 'м. Одеса, вул. Докова, 14, кв. 1',
  };
  const terms = {
    customerPerson: ' Козлової Тетяни Володимирівни ',
    customerBasis: 'права власності',
    capacityLocation: 'діючому газопроводі\nнизького тиску',
    connectionLocation: 'газопроводі-вводі',
    meteringLocation: 'на межі балансової належності',
    projectDeveloper: 'CUSTOMER',
    meterInstaller: 'GRM_OPERATOR',
  };

  it('knows its types', () => {
    expect(isNonStandardContract('NON_STANDARD')).toBe(true);
    expect(isNonStandardContract('NON_STANDARD_CAPACITY')).toBe(true);
    expect(isNonStandardContract('STANDARD')).toBe(false);
    expect(isNonStandardContract('RECONSTRUCTION')).toBe(false);
  });

  it('trims its fields and keeps a place on one line', () => {
    expect(contractFormSchema('NON_STANDARD').parse({ ...valid, ...terms })).toMatchObject({
      customerPerson: 'Козлової Тетяни Володимирівни',
      capacityLocation: 'діючому газопроводі низького тиску',
      projectDeveloper: 'CUSTOMER',
    });
  });

  it('asks a non-standard contract for every one of them, all at once', () => {
    const result = contractFormSchema('NON_STANDARD_CAPACITY').safeParse({
      ...valid,
      contractNumber: '',
      projectDeveloper: '',
    });
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual([
      'contractNumber',
      'customerPerson',
      'customerBasis',
      'capacityLocation',
      'connectionLocation',
      'meteringLocation',
      'projectDeveloper',
      'meterInstaller',
    ]);
  });

  it('asks the other types for none of them', () => {
    expect(contractFormSchema('STANDARD').safeParse(valid).success).toBe(true);
    expect(saveContractSchema.parse(valid)).toMatchObject({
      customerPerson: null,
      projectDeveloper: null,
    });
  });

  it('refuses a party it does not know', () => {
    const result = saveContractSchema.safeParse({ ...valid, meterInstaller: 'NOBODY' });
    expect(result.error?.issues[0]?.path).toEqual(['meterInstaller']);
  });
});
