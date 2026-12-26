import {
  type BillIssueDto,
  hryvniasInWords,
  nbuQrModules,
  nbuQrSignCircle,
  nbuQrUrl,
  nbuQrVersion,
} from '@tu-registry/shared';
import pdfMake from 'pdfmake/build/pdfmake';
import vfs from 'pdfmake/build/vfs_fonts';
import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';
import { longDate } from '@/shared/lib/docxTemplate';
import { formatAmountInput } from '@/shared/lib/format';

// Roboto, with Cyrillic, from pdfmake's own fonts.
pdfMake.addVirtualFileSystem(vfs);

/** pdfmake draws whole points a module: 2 pt ≈ 0.7 mm, above the 0.5 mm the rules ask for. */
const MODULE_PT = 2;
const MUTED = '#555555';

/**
 * The hryvnia sign on its white circle (додаток 1, пп. 10–12): the circle `circle` modules
 * across, the sign inscribed in one 4 modules smaller.
 */
function hryvniaSign(circle: number) {
  const size = circle * MODULE_PT;
  const inner = (circle - 4) / circle;
  // The sign drawn in a 100 × 100 box, scaled into the inner circle.
  const scale = inner;
  const shift = (100 - 100 * scale) / 2;
  return {
    svg:
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}">` +
      '<circle cx="50" cy="50" r="50" fill="#ffffff"/>' +
      `<g transform="translate(${shift} ${shift}) scale(${scale})" fill="none" stroke="#000000" ` +
      'stroke-width="9" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M30 30 C32 12 70 10 70 30 C70 46 40 52 33 64 C27 76 38 88 54 86 C63 85 69 80 71 73"/>' +
      '<path d="M18 43 H82"/><path d="M18 58 H82"/>' +
      '</g></svg>',
    width: size,
    height: size,
  };
}

/** The NBU payment QR code with the hryvnia sign in its middle, `size` points a side. */
export function paymentQr(issue: BillIssueDto): { content: Content; size: number } {
  const url = nbuQrUrl({
    recipient: issue.supplier.name,
    iban: issue.supplier.iban,
    amount: issue.amount,
    code: issue.supplier.edrpou,
    purpose: issue.purpose,
  });
  const version = nbuQrVersion(url);
  const size = nbuQrModules(version) * MODULE_PT;
  const circle = nbuQrSignCircle(version);
  const offset = ((nbuQrModules(version) - circle) / 2) * MODULE_PT;
  return {
    size,
    content: {
      stack: [
        { qr: url, version, eccLevel: 'M', fit: size },
        {
          ...hryvniaSign(circle),
          // Back up over the code's middle: the circle's centre on the code's centre.
          relativePosition: { x: offset, y: -size + offset },
        },
      ],
    },
  };
}

const amount = (value: number) => formatAmountInput(value);

/**
 * The bill as the accounts department makes it (agreed 2026-12-20), from what the registry kept
 * when it was made: the payment order's sample with the NBU QR code, the supplier and buyer, the
 * one service, the sums in figures and words, who made it.
 */
export function billPdfDefinition(issue: BillIssueDto): TDocumentDefinitions {
  const { supplier } = issue;
  const qr = paymentQr(issue);
  const title = `Рахунок на оплату № ${issue.number} від ${longDate(issue.date)}`;
  const label = (text: string): Content => ({ text, color: MUTED, fontSize: 8 });

  const sample: Content = {
    table: {
      widths: ['*', qr.size + 8],
      body: [
        [
          {
            stack: [
              // { text: 'Зразок заповнення платіжного доручення', bold: true, margin: [0, 0, 0, 6] },
              label('Отримувач'),
              { text: supplier.name, bold: true, margin: [0, 0, 0, 4] },
              {
                columns: [
                  { width: 'auto', stack: [label('Код'), { text: supplier.edrpou, bold: true }] },
                  {
                    width: '*',
                    stack: [label('КРЕДИТ рах. №'), { text: supplier.iban, bold: true }],
                  },
                ],
                columnGap: 16,
                margin: [0, 0, 0, 4],
              },
              label('Банк отримувача'),
              { text: supplier.bank, margin: [0, 0, 0, 4] },
              label('Сума'),
              { text: `${amount(issue.amount)} грн`, bold: true, margin: [0, 0, 0, 4] },
              label('Призначення платежу'),
              { text: issue.purpose },
            ],
          },
          {
            stack: [
              qr.content,
              {
                text: 'Відскануйте в застосунку банку: отримувач, сума й призначення заповняться самі',
                fontSize: 7,
                color: MUTED,
                alignment: 'center',
                margin: [0, 4, 0, 0],
              },
            ],
          },
        ],
      ],
    },
    layout: {
      hLineWidth: () => 0.5,
      vLineWidth: (index) => (index === 1 ? 0 : 0.5),
      paddingLeft: () => 8,
      paddingRight: () => 8,
      paddingTop: () => 8,
      paddingBottom: () => 8,
    },
  };

  const cell = (text: string, extra: Record<string, unknown> = {}): Content => ({
    text,
    fontSize: 9,
    ...extra,
  });
  const head = (text: string): Content => cell(text, { bold: true, alignment: 'center' });

  return {
    info: { title },
    pageSize: 'A4',
    pageMargins: [48, 40, 40, 40],
    defaultStyle: { font: 'Roboto', fontSize: 10 },
    content: [
      sample,
      {
        text: 'Рахунок дійсний протягом десяти календарних днів',
        bold: true,
        alignment: 'center',
        margin: [0, 12, 0, 12],
      },
      { text: title, bold: true, fontSize: 14 },
      {
        canvas: [{ type: 'line', x1: 0, y1: 2, x2: 507, y2: 2, lineWidth: 1.5 }],
        margin: [0, 2, 0, 10],
      },
      {
        columns: [
          { width: 90, text: 'Постачальник:', color: MUTED },
          {
            width: '*',
            stack: [
              { text: supplier.name, bold: true },
              `п/р ${supplier.iban} у банку ${supplier.bank},`,
              `юр. адреса: ${supplier.address},`,
              `код за ЄДРПОУ ${supplier.edrpou}, ІПН ${supplier.taxNumber}`,
            ],
          },
        ],
        margin: [0, 0, 0, 8],
      },
      {
        columns: [
          { width: 90, text: 'Покупець:', color: MUTED },
          { width: '*', text: issue.buyer, bold: true },
        ],
        margin: [0, 0, 0, 8],
      },
      ...(issue.contractNumber
        ? [
            {
              columns: [
                { width: 90, text: 'Договір:', color: MUTED },
                { width: '*', text: `№ ${issue.contractNumber}` },
              ],
              margin: [0, 0, 0, 8],
            } satisfies Content,
          ]
        : []),
      {
        table: {
          headerRows: 1,
          widths: [18, '*', 34, 26, 66, 66],
          body: [
            [
              head('№'),
              head('Товари (роботи, послуги)'),
              head('Кіл-сть'),
              head('Од.'),
              head('Ціна з ПДВ'),
              head('Сума з ПДВ'),
            ],
            [
              cell('1', { alignment: 'center' }),
              cell(issue.service),
              cell('1', { alignment: 'right' }),
              cell('грн'),
              cell(amount(issue.amount), { alignment: 'right', noWrap: true }),
              cell(amount(issue.amount), { alignment: 'right', noWrap: true }),
            ],
          ],
        },
        layout: { hLineWidth: () => 0.5, vLineWidth: () => 0.5 },
      },
      {
        table: {
          widths: ['*', 90],
          body: [
            [
              { text: 'Разом:', bold: true, alignment: 'right' },
              { text: amount(issue.amount), bold: true, alignment: 'right', noWrap: true },
            ],
            [
              { text: 'У тому числі ПДВ:', bold: true, alignment: 'right' },
              { text: amount(issue.vat), bold: true, alignment: 'right', noWrap: true },
            ],
          ],
        },
        layout: 'noBorders',
        margin: [0, 4, 0, 8],
      },
      // `Всього найменувань 1, на суму ${amount(issue.amount)} грн.`,
      { text: hryvniasInWords(issue.amount), bold: true },
      { text: `У т.ч. ПДВ: ${hryvniasInWords(issue.vat)}`, bold: true },
      {
        canvas: [{ type: 'line', x1: 0, y1: 2, x2: 507, y2: 2, lineWidth: 1.5 }],
        margin: [0, 8, 0, 16],
      },
      // {
      //   columns: [
      //     { width: '*', text: '' },
      //     { width: 70, text: 'Виписав(ла):', bold: true },
      //     {
      //       width: 200,
      //       stack: [
      //         {
      //           canvas: [{ type: 'line', x1: 0, y1: 10, x2: 200, y2: 10, lineWidth: 0.5 }],
      //         },
      //         { text: issue.issuedBy, fontSize: 8, alignment: 'right', margin: [0, 2, 0, 0] },
      //       ],
      //     },
      //   ],
      // },
      // { text: 'М.П.', color: MUTED, margin: [300, 24, 0, 0] },
    ],
  };
}

export const billPdf = (issue: BillIssueDto) =>
  pdfMake.createPdf(billPdfDefinition(issue)).getBlob();
