import {
  DOCX_MIME_TYPE,
  SCAN_MAX_BYTES,
  SCAN_MAX_LABEL,
  SCAN_MIME_TYPE,
} from '@tu-registry/shared';

/**
 * A scan is a PDF; a contract is also kept as a Word document (agreed 2026-11-20), a project's
 * estimate check as an IMD file (2026-11-21).
 */
export type DropzoneFileType = 'pdf' | 'docx' | 'imd';

export const FILE_TYPES = {
  pdf: {
    mime: SCAN_MIME_TYPE,
    extension: /\.pdf$/i,
    accept: 'application/pdf,.pdf',
    inputLabel: 'PDF-файл скану',
    wrongType: 'Оберіть PDF-файл',
    name: 'PDF',
    none: 'Скан не додано.',
    added: 'Скан додано',
    removal: 'Скан буде видалено після збереження.',
    view: 'Переглянути скан',
    viewIcon: 'eye',
    replace: 'Замінити скан',
    remove: 'Видалити скан',
  },
  docx: {
    mime: DOCX_MIME_TYPE,
    extension: /\.docx$/i,
    accept: `${DOCX_MIME_TYPE},.docx`,
    inputLabel: 'Файл DOCX',
    wrongType: 'Оберіть файл Word (.docx)',
    name: 'DOCX',
    none: 'Документ не додано.',
    added: 'Документ додано',
    removal: 'Документ буде видалено після збереження.',
    view: 'Завантажити документ',
    viewIcon: 'download',
    replace: 'Замінити документ',
    remove: 'Видалити документ',
  },
  // No registered type: the extension alone decides.
  imd: {
    mime: null,
    extension: /\.imd$/i,
    accept: '.imd',
    inputLabel: 'Файл IMD',
    wrongType: 'Оберіть файл .imd',
    name: 'IMD',
    none: 'Файл не додано.',
    added: 'Файл додано',
    removal: 'Файл буде видалено після збереження.',
    view: 'Завантажити файл',
    viewIcon: 'download',
    replace: 'Замінити файл',
    remove: 'Видалити файл',
  },
} as const;

/** Checks what the browser can tell; the server checks the content again. */
export function fileProblem(file: File, type: DropzoneFileType) {
  const rule = FILE_TYPES[type];
  // Some systems report no type (or a generic one); the extension is the fallback.
  const known = rule.mime !== null && file.type === rule.mime;
  const unknown = !file.type || file.type === 'application/octet-stream' || rule.mime === null;
  if (!known && !(unknown && rule.extension.test(file.name))) return rule.wrongType;
  if (file.size > SCAN_MAX_BYTES) return `Файл більший за ${SCAN_MAX_LABEL}`;
  return null;
}
