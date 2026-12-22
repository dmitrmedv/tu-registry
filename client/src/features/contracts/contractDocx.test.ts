import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fillTemplate } from '@/shared/lib/docxTemplate';
import { makeContract } from '@/test/fixtures';
import {
  type ContractDocument,
  contractFileName,
  fillContractXml,
  signatureName,
} from './contractDocx';

const template = readFileSync(join(__dirname, 'templates', 'contract-non-standard.docx'));

const doc: ContractDocument = {
  contract: makeContract({
    contractNumber: '6668',
    contractDate: '2026-09-14',
    customer: 'Козлова Тетяна Володимирівна',
    address: 'Одеська обл., м. Одеса, вул. Докова, 14, кв. 1',
    customerPerson: 'Козлової Тетяни Володимирівни',
    customerBasis: 'права власності',
    capacityLocation:
      'діючому сталевому розподільчому газопроводі низького тиску, прокладеному по вул. Докова',
    connectionLocation: 'діючому сталевому газопроводі-вводі низького тиску (підйом із землі).',
    meteringLocation: 'встановити на межі балансової належності до об’єкту замовника',
    projectDeveloper: 'CUSTOMER',
    meterInstaller: 'GRM_OPERATOR',
    signer: {
      person: 'технічного директора Ладиги Максима Валентиновича',
      basis: 'довіреності № 188 від «25» грудня 2025 року',
      position: 'Технічний директор',
      name: 'М.В. Ладига',
      city: 'м. Одеса',
    },
  }),
  app: { phone: '+380973486533', objectCategory: 'RESIDENTIAL_HOUSE', objectCategoryOther: null },
  tu: { tuNumber: '1342', preparedDate: '2026-09-14', gasFlow: 5.2, objectName: null },
};

/** The document's text, paragraph by paragraph. */
async function textOf(document: ContractDocument) {
  const zip = await fillTemplate(template, (xml) => fillContractXml(xml, document));
  const xml = await zip.file('word/document.xml')!.async('string');
  return (xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? []).map((paragraph) =>
    [...paragraph.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((match) => match[1]).join(''),
  );
}

describe('the non-standard contract as a Word document (2026-12-16)', () => {
  it('fills the template with the contract, its TU, the application and the signer', async () => {
    const text = (await textOf(doc)).join('\n');

    expect(text).not.toMatch(/\{\{/);
    expect(text).toContain('№ 6668');
    expect(text).toContain('м. Одеса14 вересня 2026');
    expect(text).toContain(
      'в особі технічного директора Ладиги Максима Валентиновича, що діє на підставі довіреності № 188 від «25» грудня 2025 року, з однієї сторони, та Козлова Тетяна Володимирівна (далі – Замовник) в особі Козлової Тетяни Володимирівни, що діє на підставі права власності, з іншої сторони',
    );
    expect(text).toContain(
      'технічних умов приєднання №1342 від 14.09.2026 (далі – технічні умови) житловий будинок, що знаходиться Одеська обл., м. Одеса, вул. Докова, 14, кв. 1, (далі - об’єкт замовника)',
    );
    expect(text).toContain(
      'встановлюється на діючому сталевому розподільчому газопроводі низького тиску, прокладеному по вул. Докова.',
    );
    // A full stop of its own is not doubled.
    expect(text).toContain('газопроводі-вводі низького тиску (підйом із землі).\n');
    expect(text).toContain(
      '- встановити на межі балансової належності до об’єкту замовника з пропускною здатністю 5,2 м3/год.',
    );
    expect(text).toContain('забезпечує - Замовник.');
    expect(text).toContain('газу - Оператор ГРМ.');
    expect(text).toContain('__________________  М.В. Ладига');
    expect(text).toContain('тел.: +380 97 348 65 33');
    expect(text).toContain('_______________ Т.В. Козлова');
  });

  it('leaves blanks for what is missing, and escapes the text', async () => {
    const text = (
      await textOf({
        contract: makeContract({ customer: 'ТОВ «Рога & Копита»', signer: null }),
        app: { phone: '', objectCategory: 'OTHER', objectCategoryOther: 'котельня' },
        tu: null,
      })
    ).join('\n');

    expect(text).not.toMatch(/\{\{/);
    // Escaped for the XML: Word shows «&».
    expect(text).toContain('та ТОВ «Рога &amp; Копита» (далі – Замовник)');
    expect(text).toContain('№____________________ від ____________________');
    expect(text).toContain('котельня, що знаходиться');
    expect(text).toContain('забезпечує - ____________________.');
  });

  it('names the object as the TU do; older TU by the application’s category (2026-12-16)', async () => {
    const withName = (await textOf({ ...doc, tu: { ...doc.tu!, objectName: 'Котельня' } })).join(
      '\n',
    );
    expect(withName).toContain('(далі – технічні умови) котельня, що знаходиться');
    expect((await textOf(doc)).join('\n')).toContain('житловий будинок, що знаходиться');
  });

  it('signs a person’s name by initials, a company’s on a blank', () => {
    expect(signatureName('Козлова Тетяна Володимирівна')).toBe('Т.В. Козлова');
    expect(signatureName('ТОВ «Укрпалет Енерджи»')).toBe('____________________');
  });

  it('names the file by the number', () => {
    expect(contractFileName({ contractNumber: '126/Р' })).toBe('Договір № 126-Р.docx');
  });
});
