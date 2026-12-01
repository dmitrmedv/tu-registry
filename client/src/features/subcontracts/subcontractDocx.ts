import {
  type AgreementSigner,
  formatHryvnias,
  hryvniasInWords,
  type SubcontractDto,
} from '@tu-registry/shared';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

/**
 * The subcontract as a Word document (agreed 2026-12-01), laid out after the sample subcontract
 * № 3526. The general contractor's requisites and the contract's terms are fixed text here: when
 * they change, this file changes. The number, date, sum, term, object's address, the
 * subcontractor's details and the signer come from the subcontract; what is missing stays a
 * blank to fill in by hand.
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
const BLANK_LINE = '____________________';

const MONTHS = [
  'січня',
  'лютого',
  'березня',
  'квітня',
  'травня',
  'червня',
  'липня',
  'серпня',
  'вересня',
  'жовтня',
  'листопада',
  'грудня',
];

/** «19 лютого 2026». */
const longDate = (iso: string) => {
  const [year, month, day] = iso.split('-').map(Number);
  return `${day} ${MONTHS[month! - 1]} ${year}`;
};
/** «20.04.2026». */
const dateText = (iso: string) => iso.split('-').reverse().join('.');

/** The general contractor's own requisites (the sample's). */
const GENERAL_CONTRACTOR = [
  'вул. Одарія, 1, 65003, м. Одеса,',
  'UA943281680000000026008121614',
  'в ПАТ "МТБ БАНК"',
  'МФО 328168',
  'Код ЄДРПОУ 03351208',
  'Свід-во ПДВ 200008806',
  'ІНН 033512015015',
];

/** Under the number: the kind of the connection, from the TU it was made after. */
const CONNECTION_TITLES: Record<SubcontractDto['connectionType'], string> = {
  STANDARD: '(стандартне приєднання)',
  NON_STANDARD: '(нестандартне приєднання)',
  NON_STANDARD_CAPACITY: '(нестандартне приєднання)',
  RECONSTRUCTION: '(реконструкція)',
};

type Run = { text: string; bold?: boolean };

const run = ({ text, bold }: Run) => new TextRun({ text, bold, font: FONT, size: SIZE });

const paragraph = (
  runs: Run[],
  options: {
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
    firstLine?: number;
    left?: number;
    before?: number;
    after?: number;
  } = {},
) =>
  new Paragraph({
    children: runs.map(run),
    alignment: options.align ?? AlignmentType.JUSTIFIED,
    indent: { firstLine: options.firstLine, left: options.left },
    spacing: { before: options.before ?? 0, after: options.after ?? 0 },
  });

const centered = (text: string, bold = false) =>
  paragraph([{ text, bold }], { align: AlignmentType.CENTER });

/** «2. Договірна ціна та порядок розрахунків». */
const heading = (number: number, text: string) =>
  paragraph([{ text: `${number}. ${text}`, bold: true }], {
    align: AlignmentType.CENTER,
    before: 240,
    after: 120,
  });

/** «2.1. …», «2.2.1. …»: the deeper, the further in. */
const item = (number: string, text: string | Run[], bold = false) =>
  paragraph(
    [{ text: `${number} `, bold }, ...(typeof text === 'string' ? [{ text, bold }] : text)],
    { firstLine: INDENT },
  );

const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const NO_BORDERS = {
  top: NONE,
  bottom: NONE,
  left: NONE,
  right: NONE,
  insideHorizontal: NONE,
  insideVertical: NONE,
};

const cell = (children: Paragraph[]) =>
  new TableCell({ children, width: { size: HALF, type: WidthType.DXA } });

const linesOf = (text: string | null) =>
  (text ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

/** Two columns without borders: «м. Одеса» and the date, or the parties' requisites. */
const twoColumns = (left: Paragraph[], right: Paragraph[]) =>
  new Table({
    width: { size: TEXT_WIDTH, type: WidthType.DXA },
    columnWidths: [HALF, HALF],
    layout: TableLayoutType.FIXED,
    borders: NO_BORDERS,
    rows: [new TableRow({ children: [cell(left), cell(right)] })],
  });

/** «… з урахуванням ПДВ» or, for a single-tax payer, «… з урахуванням єдиного податку». */
export const taxPhrase = (vatPayer: boolean) =>
  vatPayer ? 'з урахуванням ПДВ' : 'з урахуванням єдиного податку';

function requisites(subcontract: SubcontractDto, signer: AgreementSigner) {
  const sub = subcontract.subcontractor;
  const center = (text: string, bold = false) => centered(text, bold);
  const ours = [
    center('Генпідрядник:', true),
    center(''),
    center('АТ «Одесагаз»', true),
    center(''),
    ...GENERAL_CONTRACTOR.map((line) => center(line)),
    center(''),
    ...(linesOf(signer.position).length > 0
      ? linesOf(signer.position).map((line) => center(line, true))
      : [center(BLANK_LINE)]),
    center(''),
    center(`${BLANK_LINE}  ${signer.name ?? BLANK_LINE}`, true),
  ];
  const theirs = [
    center('Субпідрядник:', true),
    center(''),
    center(sub.name, true),
    center(''),
    ...linesOf(sub.address).map((line) => center(line)),
    center(sub.iban ?? BLANK_LINE),
    center(sub.bank ? `в ${sub.bank}` : BLANK_LINE),
    center(`МФО ${sub.mfo ?? BLANK_LINE}`),
    center(`ЄДРПОУ ${sub.edrpou ?? BLANK_LINE}`),
    center(''),
    center('Директор', true),
    center(sub.name, true),
    center(''),
    center(`${BLANK_LINE} ${sub.director}`, true),
  ];
  return twoColumns(ours, theirs);
}

export type SubcontractDocument = {
  subcontract: SubcontractDto;
  /** The object's address: from the TU the subcontract was made after. */
  address: string;
};

export function subcontractDocument({ subcontract, address }: SubcontractDocument) {
  const { subcontractor: sub, signer } = subcontract;
  const amount = `${formatHryvnias(subcontract.amount)}.`;
  const body = [
    centered(`ДОГОВІР СУБПІДРЯДУ № ${subcontract.contractNumber}`, true),
    centered(CONNECTION_TITLES[subcontract.connectionType]),
    centered(''),
    twoColumns(
      [paragraph([{ text: signer.city ?? BLANK_LINE }], { align: AlignmentType.LEFT })],
      [paragraph([{ text: longDate(subcontract.contractDate) }], { align: AlignmentType.RIGHT })],
    ),
    centered(''),
    paragraph(
      [
        {
          text:
            'Акціонерне Товариство «Одесагаз», надалі «Генпідрядник», в особі ' +
            `${signer.person ?? BLANK_LINE}, діючого на підставі ${signer.basis ?? BLANK_LINE}, ` +
            `з однієї сторони та ${sub.name}, надалі «Субпідрядник» в особі директора ` +
            `${sub.directorGenitive} діючого на підставі Статуту та ліцензії на будівельну ` +
            'діяльність, з іншої сторони, в подальшому разом по тексту іменовані Сторони, уклали ' +
            'Договір субпідряду про наступне:',
          bold: true,
        },
      ],
      { firstLine: INDENT },
    ),

    heading(1, 'Предмет договору'),
    item(
      '1.1.',
      'Предметом Договору є будівельно-монтажні роботи системи зовнішнього газопостачання за ' +
        `адресою ${address} згідно проектно-кошторисної документації.`,
      true,
    ),
    item(
      '1.2.',
      'Субпідрядник зобов’язується виконати власними силами будівництво зовнішньої системи ' +
        'газопостачання, передбаченої умовами цього Договору, проектно-кошторисною документацією ' +
        'Генпідрядника.',
    ),
    item(
      '1.3.',
      'Склад та обсяг робіт, які виконуються Субпідрядником у рамках даного Договору ' +
        'визначаються відповідно до проектно-кошторисної документації.',
    ),

    heading(2, 'Договірна ціна та порядок розрахунків'),
    item(
      '2.1.',
      'Вартість виконуваних робіт, передбачених п.1.1. даного Договору, розрахована відповідно ' +
        `до кошторисної документації ${taxPhrase(sub.vatPayer)}, та складає ${amount} ` +
        `(${hryvniasInWords(subcontract.amount)}).`,
      true,
    ),
    item(
      '2.2.',
      'Розрахунок за виконувані роботи за даними Договором здійснюється Генпідрядником шляхом ' +
        'переказу грошових котів на розрахунковий рахунок Субпідрядника наступним чином:',
    ),
    item(
      '2.2.1.',
      'Розрахунок за виконувані роботи здійснюється Генпідрядником протягом 30 (тридцяти) ' +
        'календарних днів з дня підписання Сторонами Акту приймання виконаних будівельних робіт ' +
        'за формою КБ-2в та Довідки про вартість виконаних будівельних робіт і витрат за формою ' +
        'КБ-3, по об’єкту, вказаному в п1.1. Договору.',
    ),
    item(
      '2.3.',
      'Договірна ціна робіт може змінюватися у випадку збільшення вартості матеріальних ресурсів ' +
        'не більш ніж 10% від вартості, вказаній у кошторисі.',
    ),
    item(
      '2.4.',
      'Зміна договірної ціни оформлюється шляхом підписання додаткових угод до даного Договору.',
    ),

    heading(3, 'Терміни початку та завершення робіт'),
    item(
      '3.1.',
      'Початок робіт – протягом (двох) робочих днів з моменту отримання Субпідрядником від ' +
        'Генпідрядника, проектно-кошторисної документації та підписання Договору.',
    ),
    item(
      '3.2.',
      `Закінчення робіт – ${dateText(subcontract.dueDate)} закріплюється підписанням актів ` +
        'приймання виконаних робіт.',
    ),
    item(
      '3.3.',
      'Рішення про перегляд термінів виконання робіт з обґрунтуванням причин оформлюється ' +
        'додатковою угодою до даного Договору.',
    ),

    heading(
      4,
      'Забезпечення робіт проектною документацією, ресурсами, послугами. Забезпечення виконання ' +
        'зобов’язань за Договором',
    ),
    item(
      '4.1.',
      'Забезпечення матеріальними ресурсами, необхідними для виконання робіт є обов’язком ' +
        'Субпідрядника.',
    ),
    item(
      '4.2.',
      'Забезпечення необхідним устаткуванням, будівельними механізмами є обов’язком ' +
        'Субпідрядника.',
    ),
    item(
      '4.3.',
      'До початку робіт Генпідрядник зобов’язується передати Субпідряднику 1 (один) комплект ' +
        'проектно-кошторисної документації, необхідної Субпідряднику для виконання робіт, ' +
        'передбачених Договором. У разі необхідності корегування проектної документації ' +
        'Субпідрядник власними та/або залученими силами виконує таке корегування.',
    ),

    heading(5, 'Права та обов’язки сторін'),
    item('5.1.', 'Субпідрядник зобов’язується:'),
    item(
      '5.1.1.',
      'Виконати власними силами та засобами, належним чином та в визначені терміни згідно з ' +
        'кошторисною документацією, використати матеріали з власного складу.',
    ),
    item(
      '5.1.2.',
      'При виконанні робіт відповідати за дотримання його робітниками вимог санітарних та ' +
        'протипожежних норм, норм з охорони праці та техніки безпеки, складування будівельних ' +
        'матеріалів та розташування техніки. Роботи виконуються під керівництвом посадових осіб ' +
        'Субпідрядника.',
    ),
    item('5.2.', 'Субпідрядник має право:'),
    item(
      '5.2.1.',
      'Отримувати сплату за виконані об’єми робіт в розмірах та в термінах, передбачених ' +
        'Договором.',
    ),
    item('5.3.', 'Генпідрядник зобов’язується:'),
    item(
      '5.3.1.',
      'Прийняти результати робіт Субпідрядника за Договором, у порядку, передбаченому діючим ' +
        'законодавством України.',
    ),
    item(
      '5.3.2.',
      'Сплатити вартість виконуваних Субпідрядником робіт, у порядку та розмірах, передбачених ' +
        'п.2.1. Договору.',
    ),
    item(
      '5.3.3.',
      'Здійснювати контроль за технічних нагляд за відповідністю якості та обсягів робіт, ' +
        'передбачених проектною документацією, будівельними нормами.',
    ),
    item(
      '5.3.4.',
      'Якщо в ході виконання робіт виникли відхилення від вищевказаних норм, Генпідрядник ' +
        'негайно повідомляє про це Субпідрядника, одночасно пропонуючи терміни усунення порушень.',
    ),
    item('5.4.', 'Генпідрядник має право:'),
    item(
      '5.4.1.',
      'Вимагати від Субпідрядника призупини виконання робіт та розірвання Договору в ' +
        'односторонньому порядку, при недотриманні Субпідрядником умов Договору.',
    ),
    item(
      '5.4.2.',
      'Протягом всього терміну виконання робіт забезпечити ведення та передачу Генпідряднику ' +
        'виконавчої документації, стосовно ходу виконання робіт.',
    ),
    item(
      '5.4.3.',
      'Виконати прибирання робочих місць від залишків матеріалів та відходів, які утворилися ' +
        'під час виконання Робіт за власні кошти.',
    ),

    heading(6, 'Режим контролю якості, матеріалів, обладнання'),
    item(
      '6.1.',
      'Обов’язком Субпідрядника є використання для виконання робіт матеріально-технічних ' +
        'ресурсів, відповідність яких підтверджується технічними паспортами та сертифікатами.',
    ),
    item(
      '6.2.',
      'В разі виявлення в ході перевірки невідповідності якості матеріалів вимогам будівельних ' +
        'норм та стандартів, передбачених проектною документацією, використання таких матеріалів ' +
        'забороняється. Неякісно виконані роботи підлягають виправленню Субпідрядником протягом ' +
        '10 (десяти) календарних днів з моменту підписання дефектного акту.',
    ),
    item(
      '6.3.',
      'При виконанні прихованих робіт Субпідрядник зобов’язаний письмово повідомити ' +
        'Генпідрядника про час та терміни виконання таких робіт не менш між за 2 (два) робочих ' +
        'дні до їх виконання та після їх виконання скласти Акт приймання-передачі виконаних ' +
        'робіт. Генпідрядник має право вимагати проведення перевірки якості прихованих робіт, в ' +
        'яких він не приймав участі.',
    ),

    heading(7, 'Порядок прийняття робіт'),
    item(
      '7.1.',
      'Не пізніше 5 (п’яти) днів з моменту закінчення робіт Субпідрядник надає Акт приймання ' +
        'виконаних будівельних робіт за формою КБ-2в та Довідку про вартість виконаних ' +
        'будівельних робіт та затрат (по формі КБ-3) для підписання Генпідряднику.',
    ),
    item(
      '7.2.',
      'Акти приймання виконаних будівельних робіт та довідки про вартість виконаних будівельних ' +
        'робіт та витрат підписуються представниками Генпідрядника в термін не пізніше ніж 10 ' +
        '(десять) робочих днів з моменту їх передачі Субпідрядником.',
    ),
    item(
      '7.3.',
      'У разі, коли під час проведення приймання виконаних робіт, будуть виявлені відхилення та ' +
        'порушення від державних будівельних норм та правил, Субпідрядник за свій рахунок ' +
        'виконує усунення недоліків в визначений Сторонами термін.',
    ),

    heading(8, 'Умови про дефекти та гарантійні терміни'),
    item(
      '8.1.',
      'Субпідрядник гарантує якість робіт, досягнення показників, визначених у проектній ' +
        'документації протягом 5 (п’яти) років з моменту прийняття Генпідрядником зазначених ' +
        'робіт.',
    ),
    item(
      '8.2.',
      'Гарантійний термін дійсний за умови дотримання правил експлуатації систем, зазначених у ' +
        'п.1.1. Договору та проведення, під час гарантійного терміну, технічного обслуговування ' +
        'збудованих систем організацією, що має відповідний дозвіл.',
    ),
    item(
      '8.3.',
      'Субпідрядник відповідає за дефекти, виявленні під час гарантійного терміну, якщо вони ' +
        'виникли з його вини.',
    ),

    heading(9, 'Відповідальність сторін'),
    item(
      '9.1.',
      'У випадку порушення Генпідрядником термінів сплати, передбачених даним Договором, ' +
        'Генпідрядник оплачує Субпідряднику пеню в розмірі подвійної облікової ставки НБУ від ' +
        'вартості несвоєчасно сплачених робіт за кожен робочий день.',
    ),
    item(
      '9.2.',
      'У випадку порушення Субпідрядником термінів виконання робіт за даним Договором ' +
        'Субпідрядник оплачує Генпідряднику пеню в розмірі подвійної облікової ставки НБУ від ' +
        'невиконаних робіт чи несвоєчасно виконаних робіт за кожен день прострочення.',
    ),
    item(
      '9.3.',
      'Субпідрядник несе відповідальність за порушення норм з охорони праці, передбачених ' +
        'діючим законодавством.',
    ),

    heading(10, 'Обґрунтування та умови зміни і припинення Договору'),
    item(
      '10.1.',
      'Даний договір може бути розірвано за узгодженням сторін чи з ініціативи однієї сторони у ' +
        'разі не виконання або неналежного виконання іншої сторони своїх обов’язків за ним.',
    ),
    item(
      '10.2.',
      'Сторона, яка вирішила розірвати Договір за своєю ініціативою, надсилає письмове ' +
        'повідомлення іншій стороні. З моменту надходження такого повідомлення іншою стороною ' +
        'виконання робіт призупиняється. Якщо протягом 20 днів винна в невиконанні або ' +
        'неналежному виконанні своїх зобов’язань сторона не усунула причин розірвання Договору та ' +
        'не надала письмової відповіді, договір вважається припиненим.',
    ),

    heading(11, 'Інші умови'),
    item(
      '11.1.',
      'Даний Договір вступає в силу з дати його підписання сторонами та діє до виконання ' +
        'сторонами своїх зобов’язань.',
    ),
    item(
      '11.2.',
      'Даний Договір складено українською мовою в 2 (двох) примірниках, по одному для кожної із ' +
        'сторін, що мають однакову силу.',
    ),
    item(
      '11.3.',
      'Субпідрядник підтверджує та гарантує, що має право вести діяльність та виконувати, ' +
        'передбачені чинним Договором, відповідно ліцензії на будівельну діяльність.',
    ),
    item(
      '11.4.',
      'Всі сторони та розбіжності, що виникають між сторонами в процесі виконання цього ' +
        'Договору, або в зв’язку з ним, вирішуються шляхом переговорів, а у випадку недосягнення ' +
        'згоди під час переговорів підлягають вирішенню у господарському суді Одеської області.',
    ),

    heading(12, 'Юридичні адреси та реквізити сторін'),
    requisites(subcontract, signer),
  ];
  return new Document({
    creator: 'Реєстр заяв на ТУ',
    title: `Договір субпідряду № ${subcontract.contractNumber}`,
    styles: { default: { document: { run: { font: FONT, size: SIZE } } } },
    sections: [
      {
        properties: {
          page: {
            size: { width: PAGE.width, height: PAGE.height },
            margin: { top: PAGE.top, bottom: PAGE.bottom, left: PAGE.left, right: PAGE.right },
          },
        },
        children: body,
      },
    ],
  });
}

export const subcontractDocx = (doc: SubcontractDocument) =>
  Packer.toBlob(subcontractDocument(doc));

/** «Договір субпідряду № 3526.docx». */
export const subcontractFileName = (subcontract: SubcontractDto) =>
  `Договір субпідряду № ${subcontract.contractNumber}.docx`;
