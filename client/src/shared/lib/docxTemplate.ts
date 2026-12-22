import JSZip from 'jszip';

/**
 * A Word template with `{{key}}` where the data go (the way of the subcontract, 2026-12-01):
 * its numbering, bold and indents stay as typed in Word.
 */

export const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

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
export const longDate = (iso: string) => {
  const [year, month, day] = iso.split('-').map(Number);
  return `${day} ${MONTHS[month! - 1]} ${year}`;
};
/** «20.04.2026». */
export const dateText = (iso: string) => iso.split('-').reverse().join('.');

/** The non-empty lines of a text. */
export const linesOf = (text: string | null) =>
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

const PARAGRAPH = /<w:p[ >][\s\S]*?<\/w:p>/g;
const KEY = /\{\{(\w+)\}\}/g;

/**
 * `word/document.xml` with the values: `single` keys are one line each; the paragraph of a
 * `multi` key is repeated, one line each. An unknown key stays as typed: the template is to be
 * fixed, not the data.
 */
export function fillTemplateXml(
  xml: string,
  single: Record<string, string>,
  multi: Record<string, string[]> = {},
) {
  const fill = (text: string, extra: Record<string, string> = {}) =>
    text.replace(KEY, (whole, key: string) => {
      const value = extra[key] ?? single[key];
      return value === undefined ? whole : escapeXml(value.replace(/\s*\n\s*/g, ' '));
    });
  return xml.replace(PARAGRAPH, (paragraph) => {
    const key = Object.keys(multi).find((name) => paragraph.includes(`{{${name}}}`));
    if (!key) return fill(paragraph);
    return multi[key]!.map((line) => fill(paragraph, { [key]: line })).join('');
  });
}

/** The filled template; `template` is the .docx's bytes. */
export async function fillTemplate(
  template: ArrayBuffer | Uint8Array,
  fill: (xml: string) => string,
) {
  const zip = await JSZip.loadAsync(template);
  const part = zip.file('word/document.xml');
  if (!part) throw new Error('Шаблон документа пошкоджено');
  zip.file('word/document.xml', fill(await part.async('string')));
  return zip;
}

/** The template at `url` filled, as a .docx blob. */
export async function templateDocx(url: string, fill: (xml: string) => string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Не вдалося завантажити шаблон документа');
  const zip = await fillTemplate(await response.arrayBuffer(), fill);
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  return new Blob([blob], { type: DOCX_TYPE });
}
