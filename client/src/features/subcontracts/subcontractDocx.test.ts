import type { SubcontractDto } from '@tu-registry/shared';
import { Packer } from 'docx';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { subcontractDocument, subcontractFileName } from './subcontractDocx';

const subcontract: SubcontractDto = {
  id: 'dddddddddddddddddddddddd',
  applicationId: 'app00000000000000000001',
  technicalConditionsId: 'tu000000000000000000001',
  connectionType: 'NON_STANDARD',
  contractNumber: '3526',
  contractDate: '2026-02-19',
  amount: 30673.42,
  workDays: 60,
  dueDate: '2026-04-20',
  subcontractorId: '5c0000000000000000000001',
  subcontractor: {
    name: 'ТОВ «Аккорд-Строй»',
    vatPayer: true,
    director: 'Хаджиоглов І.Л.',
    directorGenitive: 'Хаджиоглова І.Л.',
    address: '65005, Одеська область, м. Одеса,\nвул. Болгарська, 80-А,',
    iban: 'UA543281680000000026006178551',
    bank: 'ПАТ «МТБ БАНК» м. Чорноморськ',
    mfo: '328168',
    edrpou: '39922054',
  },
  signer: {
    person: 'технічного директора Ладиги М.В.',
    basis: 'довіреності №188 від «25» грудня 2025 року',
    position: 'Технічний директор\nАТ «Одесагаз»',
    name: 'М.В. Ладига',
    city: 'м. Одеса',
  },
  scan: null,
  estimate: null,
  estimateScan: null,
  cancellation: null,
  createdBy: { id: 'u', fullName: 'Олена Коваль' },
  createdAt: '2026-02-19T10:00:00.000Z',
  version: 1,
};
const address = 'Одеська обл., Одеський р., тг Таїровська, земельна ділянка 20/4';

/** The document's text, runs joined. */
async function textOf(doc: Parameters<typeof subcontractDocument>[0]) {
  const zip = await JSZip.loadAsync(await Packer.toBuffer(subcontractDocument(doc)));
  const xml = await zip.file('word/document.xml')!.async('string');
  return xml
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

describe('the subcontract as a Word document (2026-12-01)', () => {
  it('fills in the sample: number, date, parties, address, sum in words and the term', async () => {
    const text = await textOf({ subcontract, address });
    expect(text).toContain('ДОГОВІР СУБПІДРЯДУ № 3526');
    expect(text).toContain('(нестандартне приєднання)');
    expect(text).toContain('19 лютого 2026');
    expect(text).toContain(
      'в особі технічного директора Ладиги М.В., діючого на підставі довіреності №188 від «25» грудня 2025 року',
    );
    expect(text).toContain(
      'та ТОВ «Аккорд-Строй», надалі «Субпідрядник» в особі директора Хаджиоглова І.Л.',
    );
    expect(text).toContain(`за адресою ${address} згідно проектно-кошторисної документації`);
    expect(text).toMatch(
      /з урахуванням ПДВ, та складає 30\s673,42 грн\. \(Тридцять тисяч шістсот сімдесят три гривні 42 копійки\)/,
    );
    expect(text).toContain('Закінчення робіт – 20.04.2026');
    expect(text).toContain('в ПАТ «МТБ БАНК» м. Чорноморськ');
    expect(text).toContain('Хаджиоглов І.Л.');
    expect(text).toContain('М.В. Ладига');
    expect(subcontractFileName(subcontract)).toBe('Договір субпідряду № 3526.docx');
  });

  it('says «з урахуванням єдиного податку» for a subcontractor not paying VAT', async () => {
    const text = await textOf({
      subcontract: {
        ...subcontract,
        subcontractor: { ...subcontract.subcontractor, vatPayer: false },
      },
      address,
    });
    expect(text).toContain('кошторисної документації з урахуванням єдиного податку, та складає');
    expect(text).not.toContain('з урахуванням ПДВ');
  });
});
