import { EMPTY_SIGNER } from '@tu-registry/shared';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { makeContract } from '@/test/fixtures';
import { agreementDocument, agreementFileName } from './agreementDocx';
import { Packer } from 'docx';

const contract = makeContract({
  contractNumber: '5476',
  contractDate: '2024-08-30',
  customer: 'ТОВ «УКРПАЛЕТ ЕНЕРДЖИ»',
  address: 'Інглезі, 14а',
});
const agreement = {
  id: 'dddddddddddddddddddddddd',
  applicationId: 'app00000000000000000001',
  contractId: contract.id,
  invoiceId: '111111111111111111111111',
  kind: 'REGULAR' as const,
  agreementNumber: 1,
  agreementDate: '2026-07-03',
  amount: 554533.23,
  term: null,
  customerParty: null,
  customerDetails: null,
  payer: null,
  payerParty: null,
  payerDetails: null,
  signer: EMPTY_SIGNER,
  cancellation: null,
  createdBy: { id: 'u', fullName: 'Олена Коваль' },
  createdAt: '2026-07-03T10:00:00.000Z',
  version: 1,
};

/** The document's text, runs joined. */
async function textOf(doc: Parameters<typeof agreementDocument>[0]) {
  const zip = await JSZip.loadAsync(await Packer.toBuffer(agreementDocument(doc)));
  const xml = await zip.file('word/document.xml')!.async('string');
  return xml
    .replace(/<w:tab\/>/g, ' ')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

describe('the additional agreement as a Word document (2026-11-27)', () => {
  it('fills in the sample: the number, the contract, the date, the address and the sum in words', async () => {
    const text = await textOf({ agreement, contract });
    expect(text).toContain('Додаткова угода № 1');
    expect(text).toContain('(для приєднання, що не є стандартним) № 5476 від 30.08.2024 р.');
    expect(text).toContain('03.07.2026 р.');
    expect(text).toContain('за адресою Інглезі, 14а, до ГРМ');
    expect(text).toMatch(/складає 554\s533,23 грн\., \(/);
    expect(text).toContain(
      "(П'ятсот п'ятдесят чотири тисячі п'ятсот тридцять три гривні 23 копійки)",
    );
    expect(text).toContain('та ТОВ «УКРПАЛЕТ ЕНЕРДЖИ» (далі - Замовник)');
    // No term yet, no customer data, no signer: blanks to fill in by hand.
    expect(text).toContain(
      'в особі ____________________, що діє на підставі ____________________, з однієї сторони',
    );
    expect(text).toContain('у строк до ___.___.20___ р.');
    expect(text).toContain('(далі - Замовник) ____________________, з іншої сторони');
    expect(agreementFileName({ agreement, contract })).toBe(
      'Додаткова угода № 1 до договору № 5476.docx',
    );
  });

  it('writes the term and the customer as typed, line by line', async () => {
    const text = await textOf({
      contract,
      agreement: {
        ...agreement,
        term: '2026-12-31',
        customerParty: 'в особі директора Шевцової О.Б.',
        customerDetails: 'IBAN UA 08\nДиректор\n____ Оксана ШЕВЦОВА',
        signer: {
          person: 'технічного директора Ладиги Максима Валентиновича',
          basis: 'довіреності №188 від «25» грудня 2025р.',
          position: 'Технічний директор\nАТ «Одесагаз»',
          name: 'М.В. Ладига',
          city: 'м. Одеса',
        },
      },
    });
    expect(text).toContain('у строк до 31.12.2026 р.');
    expect(text).toContain(
      'в особі технічного директора Ладиги Максима Валентиновича, що діє на підставі довіреності №188 від «25» грудня 2025р., з однієї сторони',
    );
    expect(text).toContain('м. Одеса\n');
    expect(text).toContain('Технічний директор\nАТ «Одесагаз»\n');
    expect(text).toContain('____________________ М.В. Ладига');
    expect(text).toContain('(далі - Замовник) в особі директора Шевцової О.Б., з іншої сторони');
    expect(text).toContain('IBAN UA 08\nДиректор\n____ Оксана ШЕВЦОВА\n');
  });
});
