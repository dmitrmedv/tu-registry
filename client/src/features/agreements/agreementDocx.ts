import {
  type AgreementDto,
  type AgreementSigner,
  type ContractDto,
  formatHryvnias,
  hryvniasInWords,
} from '@tu-registry/shared';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  Table,
  TableLayoutType,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

/**
 * The additional agreement as a Word document (agreed 2026-11-27), laid out after the sample
 * agreement to contract № 5476. The operator's side (its signatory, power of attorney and
 * details) is fixed text here: when it changes, this file changes. The customer's party and
 * details come from the agreement as typed; what is missing stays a blank to fill in by hand.
 */

const FONT = 'Times New Roman';
/** Half-points: 12 pt. */
const SIZE = 24;
/** Twips: an A4 page with 2 cm margins on the left, 1.5 cm on the right. */
const PAGE = { width: 11906, height: 16838, left: 1134, right: 851, top: 851, bottom: 851 };
const TEXT_WIDTH = PAGE.width - PAGE.left - PAGE.right;
/** Word takes whole twips only. */
const HALF = Math.floor(TEXT_WIDTH / 2);
const INDENT = 567;

const BLANK_DATE = '___.___.20___';
const BLANK_LINE = '____________________';

/** The operator's own text; its signer comes from the agreement (each department has its own). */
const OPERATOR = {
  name: 'АТ «ОДЕСАГАЗ»',
  details: [
    '65003, м. Одеса, вул. Одарія, 1',
    'Код ЄДРПОУ 03351208',
    'IBAN: UA943281680000000026008121614',
    'в ПАТ "МТБ БАНК",',
    'МФО 328168',
  ],
};

/** «Акціонерне товариство … в особі …, що діє на підставі …, з однієї сторони». */
const operatorParty = (signer: AgreementSigner) =>
  'Акціонерне товариство "ОДЕСАГАЗ" (далі - Оператор ГРМ), в особі ' +
  `${signer.person ?? BLANK_LINE}, що діє на підставі ${signer.basis ?? BLANK_LINE}, ` +
  'з однієї сторони';

type Run = { text: string; bold?: boolean; italics?: boolean };

const run = ({ text, bold, italics }: Run) =>
  new TextRun({ text, bold, italics, font: FONT, size: SIZE });

const paragraph = (
  runs: Run[],
  options: {
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
    firstLine?: number;
    left?: number;
    after?: number;
  } = {},
) =>
  new Paragraph({
    children: runs.map(run),
    alignment: options.align ?? AlignmentType.JUSTIFIED,
    indent: { firstLine: options.firstLine, left: options.left },
    spacing: { after: options.after ?? 0 },
  });

const centered = (text: string, bold = false) =>
  paragraph([{ text, bold }], { align: AlignmentType.CENTER });

/** «30.08.2024». */
const dateText = (iso: string) => iso.split('-').reverse().join('.');

/** The contract's kind under its title; every connection but the standard one is not standard. */
const NOT_STANDARD = '(для приєднання, що не є стандартним)';
const CONNECTION_TITLES: Record<ContractDto['connectionType'], string> = {
  STANDARD: '(для стандартного приєднання)',
  NON_STANDARD: NOT_STANDARD,
  NON_STANDARD_CAPACITY: NOT_STANDARD,
  RECONSTRUCTION: NOT_STANDARD,
};

const NO_BORDERS = {
  top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
};

const cell = (children: Paragraph[]) =>
  new TableCell({ children, width: { size: HALF, type: WidthType.DXA } });

/** Text typed line by line, blank lines dropped. */
const linesOf = (text: string | null) =>
  (text ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

/** The parties' details and signatures, side by side, without borders. */
function signatures(customer: string, details: string | null, signer: AgreementSigner) {
  const customerLines = linesOf(details);
  const center = (text: string, bold = false) => centered(text, bold);
  const operator = [
    center(OPERATOR.name, true),
    center(''),
    ...OPERATOR.details.map((line) => center(line)),
    ...linesOf(signer.position).map((line) => center(line, true)),
    center(''),
    paragraph([{ text: `${BLANK_LINE} ` }, { text: signer.name ?? BLANK_LINE, bold: true }], {
      align: AlignmentType.CENTER,
    }),
  ];
  const theirs = [
    center(customer, true),
    ...(customerLines.length > 0
      ? customerLines.map((line) => center(line))
      : [center(''), center(BLANK_LINE), center(BLANK_LINE)]),
  ];
  const dates = (text: string) => [center(''), center(text)];
  return new Table({
    width: { size: TEXT_WIDTH, type: WidthType.DXA },
    columnWidths: [HALF, HALF],
    layout: TableLayoutType.FIXED,
    borders: NO_BORDERS,
    rows: [
      new TableRow({ children: [cell(operator), cell(theirs)] }),
      new TableRow({
        children: [cell(dates(`${BLANK_DATE} р.`)), cell(dates(`${BLANK_DATE} р.`))],
      }),
    ],
  });
}

export type AgreementDocument = {
  agreement: AgreementDto;
  contract: ContractDto;
};

export function agreementDocument({ agreement, contract }: AgreementDocument) {
  const amount = `${formatHryvnias(agreement.amount)}.`;
  const term = agreement.term ? dateText(agreement.term) : BLANK_DATE;
  const party = agreement.customerParty?.trim() || BLANK_LINE;
  const body = [
    centered(`Додаткова угода № ${agreement.agreementNumber}`, true),
    centered('до договору на приєднання до газорозподільної системи', true),
    centered(
      `${CONNECTION_TITLES[contract.connectionType]} № ${contract.contractNumber} від ${dateText(contract.contractDate)} р.`,
      true,
    ),
    centered(''),
    // «м. Одеса» on the left, the date on the right: a table holds in every viewer.
    new Table({
      width: { size: TEXT_WIDTH, type: WidthType.DXA },
      columnWidths: [HALF, HALF],
      layout: TableLayoutType.FIXED,
      borders: NO_BORDERS,
      rows: [
        new TableRow({
          children: [
            cell([
              paragraph([{ text: agreement.signer.city ?? BLANK_LINE }], {
                align: AlignmentType.LEFT,
                left: INDENT,
              }),
            ]),
            cell([
              paragraph([{ text: `${dateText(agreement.agreementDate)} р.`, bold: true }], {
                align: AlignmentType.RIGHT,
              }),
            ]),
          ],
        }),
      ],
    }),
    centered(''),
    paragraph(
      [
        {
          text:
            `${operatorParty(agreement.signer)}, та ${contract.customer} (далі - Замовник) ${party}, з іншої ` +
            'сторони (далі – Сторони), керуючись п. 4 Глави 2 Розділу V Кодексу ГРМ, пп. 5 п. 2 ' +
            'Розділу ІІІ, п. 1 Розділу ІV та п. 1 Розділу VIII договору на приєднання до ' +
            'газорозподільної системи уклали дану додаткову угоду про наступне:',
        },
      ],
      { firstLine: INDENT },
    ),
    paragraph(
      [
        {
          text:
            "1. Вартість послуги Оператора ГРМ з приєднання об'єкта замовника, що знаходиться " +
            'за адресою ',
        },
        { text: contract.address, bold: true, italics: true },
        {
          text:
            ', до ГРМ (плата за приєднання) відповідно до методології встановлення плати за ' +
            'приєднання, затвердженої Регулятором, складає ',
        },
        { text: amount, bold: true, italics: true },
        { text: ', (' },
        { text: hryvniasInWords(agreement.amount), italics: true },
        { text: ').' },
      ],
      { firstLine: INDENT },
    ),
    paragraph(
      [
        {
          text:
            '1.1. Сума вказана в пункті 1 цього додатку, повинна бути оплачена протягом ' +
            'десяти календарних днів з моменту дати видачі рахунку.',
        },
      ],
      { left: INDENT * 2 },
    ),
    paragraph(
      [
        {
          text:
            '1.2. При несвоєчасній оплаті, згідно пункту 1.1, оператор ГРМ має право змінити ' +
            'вартість послуг.',
        },
      ],
      { left: INDENT * 2 },
    ),
    paragraph(
      [
        {
          text:
            '1.3. Після закінчення терміну виставленого в рахунку, замовник повинен ' +
            'звернутися з заявою для уточнення вартості послуг до оператора ГРМ та отримати ' +
            'новий рахунок.',
        },
      ],
      { left: INDENT * 2 },
    ),
    paragraph(
      [
        {
          text:
            '2. Оператор ГРМ забезпечує приєднання об’єкта Замовника до газорозподільної ' +
            'мережі (будівництво зовнішніх газових мереж від місця забезпечення потужності до ' +
            `точки приєднання) у строк до ${term} р., за умови оплати вартості послуги з ` +
            'приєднання об’єкта Замовника, зазначеної в пункті 1 цієї Додаткової угоди.',
        },
      ],
      { firstLine: INDENT, after: 360 },
    ),
    signatures(contract.customer, agreement.customerDetails, agreement.signer),
  ];
  return new Document({
    creator: 'Реєстр заяв на ТУ',
    title: `Додаткова угода № ${agreement.agreementNumber}`,
    styles: { default: { document: { run: { font: FONT, size: SIZE } } } },
    sections: [
      {
        properties: {
          page: {
            size: { width: PAGE.width, height: PAGE.height },
            margin: {
              top: PAGE.top,
              bottom: PAGE.bottom,
              left: PAGE.left,
              right: PAGE.right,
            },
          },
        },
        children: body,
      },
    ],
  });
}

export const agreementDocx = (doc: AgreementDocument) => Packer.toBlob(agreementDocument(doc));

/** «Додаткова угода № 1 до договору № 5476.docx». */
export const agreementFileName = ({ agreement, contract }: AgreementDocument) =>
  `Додаткова угода № ${agreement.agreementNumber} до договору № ${contract.contractNumber}.docx`;
