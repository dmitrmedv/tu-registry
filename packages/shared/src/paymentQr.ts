import { toKopecks } from './money';

/**
 * The payment QR code of the National Bank of Ukraine (agreed 2026-12-20): format version 002 of
 * the NBU rules (постанова Правління НБУ від 19.08.2025 № 97, додаток 3), read by the payment
 * apps of all banks. The code holds a hyperlink: the app's start code and, in Base64URL, the
 * data lines, each ended by LF:
 *
 *   BCD · 002 · encoding (2 — Windows-1251) · UCT · BIC (reserved, empty) · recipient · IBAN ·
 *   «UAH<sum>» · recipient's code · purpose code (reserved) · reference (reserved) · purpose
 *   (the display line, empty, is left out)
 *
 * The whole hyperlink is at most 507 bytes, so Windows-1251 (one byte a Cyrillic letter) and not
 * UTF-8; a purpose too long is shortened from its end (`fitNbuQrPurpose`).
 */
export const NBU_QR_START = 'https://bank.gov.ua/qr/';
export const NBU_QR_MAX_BYTES = 507;
export const NBU_QR_RECIPIENT_MAX = 140;
export const NBU_QR_PURPOSE_MAX = 420;

export type NbuQrData = {
  recipient: string;
  iban: string;
  /** Hryvnias; none — the payer enters the sum. */
  amount: number | null;
  /** ЄДРПОУ (or РНОКПП) of the recipient. */
  code: string;
  purpose: string;
};

/**
 * Windows-1251's upper half, 0x80–0xFF, in order; 0x98 is unassigned (U+FFFD here). Written
 * out: the shared code runs where TextDecoder may not know this charset.
 */
const WIN1251_HIGH =
  'ЂЃ‚ѓ„…†‡€‰Љ‹ЊЌЋЏђ‘’“”•–—\uFFFD™љ›њќћџ' +
  '\u00A0ЎўЈ¤Ґ¦§Ё©Є«¬\u00AD®Ї°±Ііґµ¶·ё№є»јЅѕї' +
  'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдежзийклмнопрстуфхцчшщъыьэюя';

let win1251: Map<string, number> | null = null;

/** Unicode → Windows-1251 for the upper half. */
function win1251Table() {
  if (!win1251) {
    win1251 = new Map();
    for (const [index, char] of Array.from(WIN1251_HIGH).entries()) {
      if (char !== '\uFFFD') win1251.set(char, 0x80 + index);
    }
  }
  return win1251;
}

/**
 * The text as the QR code may carry it: one line, codes 32–255 of Windows-1251 except 127, 152
 * and 160 (додаток 1, п. 4). Line breaks, tabs and no-break spaces become spaces; characters
 * Windows-1251 lacks are dropped.
 */
export function nbuQrText(value: string) {
  const table = win1251Table();
  let result = '';
  for (const char of value.replace(/[\s\u00a0]/g, ' ')) {
    const code = char.charCodeAt(0);
    if (char.length === 1 && code >= 0x20 && code < 0x7f) result += char;
    else {
      const byte = table.get(char);
      if (byte !== undefined && byte !== 0x98 && byte !== 0xa0 && byte !== 0xad) result += char;
    }
  }
  return result.replace(/ {2,}/g, ' ').trim();
}

/** The payload's bytes; its fields are already cleaned by `nbuQrText`, its LFs kept. */
function toWin1251(payload: string) {
  const table = win1251Table();
  return Array.from(payload, (char) =>
    char.charCodeAt(0) < 0x80 ? char.charCodeAt(0) : table.get(char)!,
  );
}

/**
 * «UAH1959.71»; whole hryvnias without kopecks («UAH3», not «UAH3.00»), otherwise exactly two
 * digits after the point (додаток 3, п. 4, підпункт 8).
 */
export function nbuQrAmount(amount: number | null) {
  if (amount === null) return '';
  const kopecks = toKopecks(amount);
  const hryvnias = Math.floor(kopecks / 100);
  const rest = kopecks % 100;
  return rest === 0 ? `UAH${hryvnias}` : `UAH${hryvnias}.${String(rest).padStart(2, '0')}`;
}

const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** RFC 4648 §5, without padding. */
function base64Url(bytes: number[]) {
  let result = '';
  for (let at = 0; at < bytes.length; at += 3) {
    const [a, b, c] = [bytes[at]!, bytes[at + 1], bytes[at + 2]];
    const chunk = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    result += BASE64URL[(chunk >> 18) & 63]! + BASE64URL[(chunk >> 12) & 63]!;
    if (b !== undefined) result += BASE64URL[(chunk >> 6) & 63]!;
    if (c !== undefined) result += BASE64URL[chunk & 63]!;
  }
  return result;
}

/**
 * The data lines as the rules lay them out, each ended by LF. The empty display line is left
 * out, as in the NBU's own encoded example (додаток 3, таблиця 4).
 */
export function nbuQrPayload(data: NbuQrData) {
  const lines = [
    'BCD',
    '002',
    '2',
    'UCT',
    '',
    nbuQrText(data.recipient),
    data.iban.replace(/\s/g, '').toUpperCase(),
    nbuQrAmount(data.amount),
    data.code.trim(),
    '',
    '',
    nbuQrText(data.purpose),
  ];
  return lines.map((line) => `${line}\n`).join('');
}

/** The hyperlink the QR code holds; throws when the data break the rules' limits. */
export function nbuQrUrl(data: NbuQrData) {
  const recipient = nbuQrText(data.recipient);
  const purpose = nbuQrText(data.purpose);
  if (!recipient || recipient.length > NBU_QR_RECIPIENT_MAX) {
    throw new Error(`QR: отримувач — від 1 до ${NBU_QR_RECIPIENT_MAX} символів`);
  }
  if (!purpose || purpose.length > NBU_QR_PURPOSE_MAX) {
    throw new Error(`QR: призначення платежу — від 1 до ${NBU_QR_PURPOSE_MAX} символів`);
  }
  const url = NBU_QR_START + base64Url(toWin1251(nbuQrPayload(data)));
  if (url.length > NBU_QR_MAX_BYTES) {
    throw new Error(`QR: дані перевищують ${NBU_QR_MAX_BYTES} байт`);
  }
  return url;
}

/**
 * The purpose as the QR code can hold it with the other data: whole, or cut from its end at a
 * word (what identifies the payment goes first), never shorter than `keep` characters. The bill
 * prints the same text: the rules want the bill and the code to say the same.
 */
export function fitNbuQrPurpose(data: NbuQrData, keep = 40) {
  let purpose = nbuQrText(data.purpose).slice(0, NBU_QR_PURPOSE_MAX).trim();
  const fits = (text: string) => {
    try {
      nbuQrUrl({ ...data, purpose: text });
      return true;
    } catch {
      return false;
    }
  };
  while (!fits(purpose)) {
    const cut = purpose.lastIndexOf(' ', purpose.length - 2);
    const shorter = (cut > keep ? purpose.slice(0, cut) : purpose.slice(0, -1))
      .replace(/[\s,;:.]+$/, '')
      .trim();
    if (shorter.length < keep || shorter === purpose) {
      throw new Error('QR: реквізити не вміщуються в QR-код');
    }
    purpose = shorter;
  }
  return purpose;
}

/**
 * The purpose a bank takes whole (2026-12-20): banking apps cut a longer one. The QR code may
 * hold 420 characters, but the payment order is what the accountant reads.
 */
export const PAYMENT_PURPOSE_MAX = 255;

/** The words of an address as the post writes them short, whole words only. */
const ADDRESS_WORDS: [RegExp, string][] = (
  [
    ['селище міського типу', 'смт'],
    ['область', 'обл.'],
    ['району', 'р-ну'],
    ['район', 'р-н'],
    ['місто', 'м.'],
    ['селище', 'с-ще'],
    ['село', 'с.'],
    ['вулиця', 'вул.'],
    ['провулок', 'пров.'],
    ['проспект', 'просп.'],
    ['бульвар', 'бульв.'],
    ['площа', 'пл.'],
    ['шосе', 'ш.'],
    ['будинок', 'буд.'],
    ['будинку', 'буд.'],
    ['квартира', 'кв.'],
    ['корпус', 'корп.'],
  ] as const
).map(([word, short]) => [new RegExp(`(?<!\\p{L})${word}(?!\\p{L})`, 'giu'), short]);

/** «Одеська область, місто Одеса, вулиця Нестеренка, будинок 36» → «Одеська обл., м. Одеса, вул. Нестеренка, буд. 36». */
export function abbreviateAddress(address: string) {
  return ADDRESS_WORDS.reduce((text, [word, short]) => text.replace(word, short), address)
    .replace(/\s+/g, ' ')
    .trim();
}

/** The address without its region and district, when a settlement is left: «м. Одеса, вул. …». */
function withoutRegion(address: string) {
  const parts = address.split(',').map((part) => part.trim());
  const rest = parts.filter((part) => !/(?<!\p{L})(обл\.|р-н|р-ну)(?!\p{L})/iu.test(part));
  return rest.length > 0 && rest.length < parts.length ? rest.join(', ') : address;
}

/** Cut at a word from the end to `length` characters at most, never below `keep`. */
function cutText(text: string, length: number, keep: number) {
  if (text.length <= length) return text;
  const limit = Math.max(length, keep);
  const head = text.slice(0, limit + 1);
  const space = head.lastIndexOf(' ');
  return (space > keep ? head.slice(0, space) : text.slice(0, limit)).replace(/[\s,;:.]+$/, '');
}

/**
 * The purpose of a bill made by the registry (2026-12-20): `head` — what identifies the payment
 * (the bill, what it is for) — then the buyer and the address, within `max` characters and the
 * QR code. When too long: the address is written short, then without its region and district,
 * then the buyer's name is cut from its end (at a word); only then the address. The head is
 * never cut. The bill prints the same text.
 */
export function fitPaymentPurpose(
  data: Omit<NbuQrData, 'purpose'>,
  parts: { head: string; buyer: string; address: string },
  max = PAYMENT_PURPOSE_MAX,
) {
  const head = nbuQrText(parts.head);
  const buyer = nbuQrText(parts.buyer);
  const join = (buyerText: string, addressText: string) =>
    [head, buyerText, addressText].filter(Boolean).join(', ');
  const fits = (text: string) => {
    if (text.length > max) return false;
    try {
      nbuQrUrl({ ...data, purpose: text });
      return true;
    } catch {
      return false;
    }
  };
  const full = nbuQrText(parts.address);
  const short = nbuQrText(abbreviateAddress(parts.address));
  const local = withoutRegion(short);
  for (const address of [full, short, local]) {
    if (fits(join(buyer, address))) return join(buyer, address);
  }
  // The buyer's name cut, as little as needed, keeping 20 characters of it.
  for (let length = buyer.length - 1; length >= 20; length--) {
    const text = join(cutText(buyer, length, 20), local);
    if (fits(text)) return text;
  }
  const shortBuyer = cutText(buyer, 20, 20);
  for (let length = local.length - 1; length >= 0; length--) {
    const text = join(shortBuyer, cutText(local, length, 0));
    if (fits(text)) return text;
  }
  if (fits(head)) return head;
  throw new Error('QR: реквізити не вміщуються в QR-код');
}

/** Bytes a QR code of versions 10–17 holds at error correction level M (ISO/IEC 18004). */
const BYTES_AT_M: Record<number, number> = {
  10: 213,
  11: 251,
  12: 287,
  13: 331,
  14: 362,
  15: 412,
  16: 450,
  17: 504,
};

/**
 * The QR code's version for the hyperlink: versions 10 to 20 are allowed (додаток 1, п. 5), 17
 * at most for format 002; level M, as the hryvnia sign in the middle rules out L (п. 13).
 */
export function nbuQrVersion(url: string) {
  // The hyperlink is ASCII (Base64URL): a character a byte.
  const bytes = url.length;
  for (let version = 10; version <= 17; version++) {
    if (bytes <= BYTES_AT_M[version]!) return version;
  }
  throw new Error(`QR: дані перевищують ${NBU_QR_MAX_BYTES} байт`);
}

/** Modules a side: version × 4 + 17 (додаток 1, п. 7). */
export const nbuQrModules = (version: number) => version * 4 + 17;

/**
 * The white circle under the hryvnia sign, in modules (додаток 1, п. 11): 17 for version 10,
 * 19 for 11–12, 21 for 13, 23 for 14–15, 25 for 16–17. The sign itself is 4 modules smaller.
 */
export function nbuQrSignCircle(version: number) {
  if (version <= 10) return 17;
  if (version <= 12) return 19;
  if (version === 13) return 21;
  if (version <= 15) return 23;
  return 25;
}
