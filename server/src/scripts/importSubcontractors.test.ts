import { createSubcontractorSchema } from '@tu-registry/shared';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { rowsOf } from './importSubcontractors';

describe('rowsOf (the register of subcontractors, 2026-12-01)', () => {
  it('reads the sheet as the form would: numbers as text, the VAT flag, blanks skipped', () => {
    const sheet = new ExcelJS.Workbook().addWorksheet('Лист2');
    sheet.addRow([
      'Назва',
      'платник ПДВ',
      'директор',
      'директора',
      'юр. адреса',
      'IBAN',
      'банк',
      'МФО',
      'Код ЄДРПОУ',
    ]);
    sheet.addRow([
      'ПП "Теплогазмонтаж"',
      'false',
      'Сербул С.В.',
      'Сербула С.В.',
      'вул. Б. Хмельницького, 21а',
      'UA41',
      'АТ КБ «Приватбанк»',
      328704,
      32580924,
    ]);
    sheet.addRow([]);
    const rows = rowsOf(sheet);
    expect(rows).toHaveLength(1);
    expect(createSubcontractorSchema.parse(rows[0]!.input)).toMatchObject({
      name: 'ПП "Теплогазмонтаж"',
      vatPayer: false,
      mfo: '328704',
      edrpou: '32580924',
    });
  });
});
