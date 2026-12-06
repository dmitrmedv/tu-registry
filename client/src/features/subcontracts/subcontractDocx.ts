import { formatHryvnias, hryvniasInWords, type SubcontractDto } from '@tu-registry/shared';
import JSZip from 'jszip';
import templateUrl from './templates/subcontract.docx?url';

/**
 * The subcontract as a Word document (agreed 2026-12-01; a template since 2026-12-01): the sample
 * subcontract № 3526 itself, its numbering, bold, italics and indents as they are, with
 * `{{key}}` where the subcontract's own data go. The general contractor's requisites and the
 * contract's terms are the template's text: to change them, change the template in Word (type
 * each `{{key}}` in one go, so that Word keeps it whole). What is missing stays a blank to fill
 * in by hand.
 */

const BLANK_LINE = '____________________';
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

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

/** Under the number: the kind of the connection, from the TU it was made after. */
const CONNECTION_TITLES: Record<SubcontractDto['connectionType'], string> = {
  STANDARD: '(стандартне приєднання)',
  NON_STANDARD: '(нестандартне приєднання)',
  NON_STANDARD_CAPACITY: '(нестандартне приєднання)',
  RECONSTRUCTION: '(реконструкція)',
};

/** «… з урахуванням ПДВ» or, for a single-tax payer, «… з урахуванням єдиного податку». */
export const taxPhrase = (vatPayer: boolean) =>
  vatPayer ? 'з урахуванням ПДВ' : 'з урахуванням єдиного податку';

const linesOf = (text: string | null) =>
  (text ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

const escapeXml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export type SubcontractDocument = {
  subcontract: SubcontractDto;
  /** The object's address: from the TU the subcontract was made after. */
  address: string;
};

/** The template's keys: one line each. */
function values({ subcontract, address }: SubcontractDocument): Record<string, string> {
  const { subcontractor: sub, signer } = subcontract;
  return {
    number: subcontract.contractNumber,
    connection: CONNECTION_TITLES[subcontract.connectionType],
    city: signer.city ?? BLANK_LINE,
    date: longDate(subcontract.contractDate),
    signerPerson: signer.person ?? BLANK_LINE,
    signerBasis: signer.basis ?? BLANK_LINE,
    subName: sub.name,
    directorGenitive: sub.directorGenitive,
    address: address || BLANK_LINE,
    taxPhrase: taxPhrase(sub.vatPayer),
    amount: `${formatHryvnias(subcontract.amount)}.`,
    amountWords: hryvniasInWords(subcontract.amount),
    dueDate: dateText(subcontract.dueDate),
    signerName: signer.name ?? BLANK_LINE,
    subIban: sub.iban ?? BLANK_LINE,
    subBank: sub.bank ?? BLANK_LINE,
    subMfo: sub.mfo ?? BLANK_LINE,
    subEdrpou: sub.edrpou ?? BLANK_LINE,
    director: sub.director,
  };
}

/** Keys of several lines: their paragraph is repeated, one line each. */
function lineValues({ subcontract }: SubcontractDocument): Record<string, string[]> {
  const position = linesOf(subcontract.signer.position);
  const address = linesOf(subcontract.subcontractor.address);
  return {
    signerPosition: position.length > 0 ? position : [BLANK_LINE],
    subAddress: address.length > 0 ? address : [BLANK_LINE],
  };
}

const PARAGRAPH = /<w:p[ >][\s\S]*?<\/w:p>/g;
const KEY = /\{\{(\w+)\}\}/g;

/** The template's `word/document.xml` with the subcontract's data. */
export function fillDocumentXml(xml: string, doc: SubcontractDocument) {
  const single = values(doc);
  const multi = lineValues(doc);
  const fill = (text: string, extra: Record<string, string> = {}) =>
    text.replace(KEY, (whole, key: string) => {
      const value = extra[key] ?? single[key];
      // An unknown key stays as typed: the template is to be fixed, not the data.
      return value === undefined ? whole : escapeXml(value.replace(/\s*\n\s*/g, ' '));
    });
  return xml.replace(PARAGRAPH, (paragraph) => {
    const key = Object.keys(multi).find((name) => paragraph.includes(`{{${name}}}`));
    if (!key) return fill(paragraph);
    return multi[key]!.map((line) => fill(paragraph, { [key]: line })).join('');
  });
}

/** The filled template; `template` is the .docx's bytes. */
export async function fillSubcontractTemplate(
  template: ArrayBuffer | Uint8Array,
  doc: SubcontractDocument,
) {
  const zip = await JSZip.loadAsync(template);
  const part = zip.file('word/document.xml');
  if (!part) throw new Error('Шаблон договору субпідряду пошкоджено');
  zip.file('word/document.xml', fillDocumentXml(await part.async('string'), doc));
  return zip;
}

export async function subcontractDocx(doc: SubcontractDocument) {
  const response = await fetch(templateUrl);
  if (!response.ok) throw new Error('Не вдалося завантажити шаблон договору субпідряду');
  const zip = await fillSubcontractTemplate(await response.arrayBuffer(), doc);
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  return new Blob([blob], { type: DOCX_TYPE });
}

/** «Договір субпідряду № 3526.docx». */
export const subcontractFileName = (subcontract: SubcontractDto) =>
  `Договір субпідряду № ${subcontract.contractNumber}.docx`;
