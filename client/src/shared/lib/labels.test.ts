import { describe, expect, it } from 'vitest';
import { describeDocumentChange, formatFieldValue } from './labels';

describe('describeDocumentChange: a bill', () => {
  it('names a line by its key, the earthworks by their work', () => {
    expect(
      describeDocumentChange('BILL', {
        field: 'line:EARTHWORKS:Нанесення геодезії',
        oldValue: null,
        newValue: '№ 13',
      }),
    ).toEqual({ label: 'Нанесення геодезії', oldValue: null, newValue: '№ 13' });
    expect(
      describeDocumentChange('BILL', { field: 'line:TIE_IN', oldValue: '№ 1', newValue: null }),
    ).toEqual({ label: 'Врізання', oldValue: '№ 1', newValue: '—' });
  });

  it('tells what happened to a line scan, never its file', () => {
    expect(
      describeDocumentChange('BILL', {
        field: 'scan:CONSTRUCTION',
        oldValue: 'файл',
        newValue: null,
      }),
    ).toEqual({
      label: 'Скан рахунку: Будівельно-монтажні роботи',
      oldValue: null,
      newValue: 'видалено',
    });
    expect(
      describeDocumentChange('BILL', { field: 'receipt:TIE_IN', oldValue: null, newValue: 'файл' }),
    ).toEqual({ label: 'Скан квитанції: Врізання', oldValue: null, newValue: 'додано' });
  });

  it('labels the agreement and the contract', () => {
    expect(
      describeDocumentChange('BILL', { field: 'contract', oldValue: '1-8', newValue: '2-8' }),
    ).toEqual({ label: 'Договір', oldValue: '1-8', newValue: '2-8' });
  });
});

describe('formatFieldValue: the lists of contacts (2026-11-26)', () => {
  it('shows phones formatted, emails as they are, an emptied list as «—»', () => {
    expect(formatFieldValue('extraPhones', ['+380501112233', '+380445556677'])).toBe(
      '+380 50 111 22 33, +380 44 555 66 77',
    );
    expect(formatFieldValue('extraEmails', ['a@b.ua'])).toBe('a@b.ua');
    expect(formatFieldValue('extraEmails', [])).toBe('—');
  });
});
