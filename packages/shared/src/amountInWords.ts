/**
 * A sum in Ukrainian words, as contracts write it (2026-11-27): «П'ятсот п'ятдесят чотири тисячі
 * п'ятсот тридцять три гривні 23 копійки» — hryvnias in words, kopecks in digits.
 */

const ONES_MALE = ['', 'один', 'два', 'три', 'чотири', "п'ять", 'шість', 'сім', 'вісім', "дев'ять"];
const ONES_FEMALE = ['', 'одна', 'дві', ...ONES_MALE.slice(3)];
const TEENS = [
  'десять',
  'одинадцять',
  'дванадцять',
  'тринадцять',
  'чотирнадцять',
  "п'ятнадцять",
  'шістнадцять',
  'сімнадцять',
  'вісімнадцять',
  "дев'ятнадцять",
];
const TENS = [
  '',
  '',
  'двадцять',
  'тридцять',
  'сорок',
  "п'ятдесят",
  'шістдесят',
  'сімдесят',
  'вісімдесят',
  "дев'яносто",
];
const HUNDREDS = [
  '',
  'сто',
  'двісті',
  'триста',
  'чотириста',
  "п'ятсот",
  'шістсот',
  'сімсот',
  'вісімсот',
  "дев'ятсот",
];

/** [one, two to four, five and more]: «гривня», «гривні», «гривень». */
type Forms = readonly [string, string, string];

/** The form of the noun after `n`: 1 and 21 — one, 2–4 and 22 — few, 5–20 and 0 — many. */
export function pluralUk(n: number, forms: Forms) {
  const lastTwo = n % 100;
  const last = n % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return forms[2];
  if (last === 1) return forms[0];
  if (last >= 2 && last <= 4) return forms[1];
  return forms[2];
}

/** 0–999 in words, the units in the gender of the noun after them. */
function triadWords(n: number, female: boolean) {
  const words = [HUNDREDS[Math.floor(n / 100)]];
  const rest = n % 100;
  if (rest >= 10 && rest < 20) words.push(TEENS[rest - 10]);
  else {
    words.push(TENS[Math.floor(rest / 10)]);
    words.push((female ? ONES_FEMALE : ONES_MALE)[rest % 10]);
  }
  return words.filter(Boolean).join(' ');
}

const SCALES: { forms: Forms; female: boolean }[] = [
  { forms: ['', '', ''], female: true },
  { forms: ['тисяча', 'тисячі', 'тисяч'], female: true },
  { forms: ['мільйон', 'мільйони', 'мільйонів'], female: false },
  { forms: ['мільярд', 'мільярди', 'мільярдів'], female: false },
];

/** A whole number in words for a feminine noun («гривня»): 21 → «двадцять одна». */
export function integerInWordsUk(n: number) {
  if (n === 0) return 'нуль';
  const parts: string[] = [];
  for (let scale = 0, rest = n; rest > 0; scale += 1, rest = Math.floor(rest / 1000)) {
    const triad = rest % 1000;
    if (triad === 0) continue;
    const { forms, female } = SCALES[scale]!;
    const noun = scale === 0 ? '' : pluralUk(triad, forms);
    parts.unshift([triadWords(triad, female), noun].filter(Boolean).join(' '));
  }
  return parts.join(' ');
}

/** 554533.23 → «П'ятсот п'ятдесят чотири тисячі п'ятсот тридцять три гривні 23 копійки». */
export function hryvniasInWords(amount: number) {
  const kopecks = Math.round(amount * 100);
  const hryvnias = Math.floor(kopecks / 100);
  const cents = kopecks % 100;
  const words = integerInWordsUk(hryvnias);
  const text = [
    words,
    pluralUk(hryvnias, ['гривня', 'гривні', 'гривень']),
    String(cents).padStart(2, '0'),
    pluralUk(cents, ['копійка', 'копійки', 'копійок']),
  ].join(' ');
  return text.charAt(0).toLocaleUpperCase('uk') + text.slice(1);
}
