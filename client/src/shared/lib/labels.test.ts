import { describe, expect, it } from 'vitest';
import { describeDocumentChange } from './labels';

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
    ).toEqual({ label: 'Скан: Будівельно-монтажні роботи', oldValue: null, newValue: 'видалено' });
  });

  it('labels the agreement and the contract', () => {
    expect(
      describeDocumentChange('BILL', { field: 'contract', oldValue: '1-8', newValue: '2-8' }),
    ).toEqual({ label: 'Договір', oldValue: '1-8', newValue: '2-8' });
  });
});
