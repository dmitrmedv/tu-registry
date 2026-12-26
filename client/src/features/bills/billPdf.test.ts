import { type BillIssueDto, nbuQrUrl } from '@tu-registry/shared';
import { describe, expect, it } from 'vitest';
import { billPdfDefinition } from './billPdf';

const issue: BillIssueDto = {
  number: '28297',
  date: '2026-11-19',
  amount: 1959.71,
  vat: 326.62,
  service:
    'Сплата за нестандартне приєднання до газових мереж (будівельно-монтажні роботи) за адресою: ' +
    'пров. Гетьмана Петра Дорошенка 11 кв. 4',
  buyer: 'ГОРБАЧОВ МАКСИМ СЕРГІЙОВИЧ',
  contractNumber: 'ДОГ.6615',
  purpose: 'Оплата за рах. № 28297 від 19.11.2026, дог. № ДОГ.6615',
  supplier: {
    name: 'АКЦІОНЕРНЕ ТОВАРИСТВО "ОДЕСАГАЗ"',
    iban: 'UA943281680000000026008121614',
    bank: 'ПАТ "МТБ БАНК"',
    edrpou: '03351208',
    taxNumber: '033512015015',
    address: 'Одеська обл., м. Одеса, вул. Одарія, будинок № 1',
  },
  issuedBy: 'Поліщук Т.С.',
  issuedAt: '2026-11-19T10:00:00.000Z',
};

/** Every string and node of the definition, flat. */
function walk(node: unknown, found: unknown[] = []): unknown[] {
  if (Array.isArray(node)) node.forEach((item) => walk(item, found));
  else if (node && typeof node === 'object') {
    found.push(node);
    Object.values(node).forEach((value) => walk(value, found));
  } else if (typeof node === 'string') found.push(node);
  return found;
}

describe('billPdfDefinition', () => {
  const definition = billPdfDefinition(issue);
  const nodes = walk(definition.content);
  const text = nodes.filter((node): node is string => typeof node === 'string').join('\n');

  it('says what the accounts department’s bill says', () => {
    expect(definition.info?.title).toBe('Рахунок на оплату № 28297 від 19 листопада 2026');
    // expect(text).toContain('Зразок заповнення платіжного доручення');
    expect(text).toContain('UA943281680000000026008121614');
    expect(text).toContain('ГОРБАЧОВ МАКСИМ СЕРГІЙОВИЧ');
    expect(text).toContain('№ ДОГ.6615');
    expect(text).toMatch(/1\s959,71/);
    expect(text).toContain("Одна тисяча дев'ятсот п'ятдесят дев'ять гривень 71 копійка");
    // Not who made it: the line «Виписав(ла)» is taken off the bill (2026-12-22).
    expect(text).not.toContain('Виписав(ла)');
    expect(text).not.toContain('Поліщук Т.С.');
    expect(text).toContain(issue.purpose);
  });

  it('carries the NBU QR code of the same data, level M, the hryvnia sign over its middle', () => {
    const qr = nodes.find(
      (node): node is { qr: string; version: number; eccLevel: string; fit: number } =>
        typeof node === 'object' && node !== null && 'qr' in node,
    )!;
    expect(qr.qr).toBe(
      nbuQrUrl({
        recipient: issue.supplier.name,
        iban: issue.supplier.iban,
        amount: issue.amount,
        code: issue.supplier.edrpou,
        purpose: issue.purpose,
      }),
    );
    expect(qr.eccLevel).toBe('M');
    expect(qr.version).toBeGreaterThanOrEqual(10);
    expect(qr.fit).toBe((qr.version * 4 + 17) * 2);
    const sign = nodes.find(
      (node): node is { svg: string; width: number } =>
        typeof node === 'object' && node !== null && 'svg' in node,
    )!;
    expect(sign.svg).toContain('<circle');
    expect(sign.width).toBeLessThan(qr.fit / 2);
  });
});
