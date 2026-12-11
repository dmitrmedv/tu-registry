const dateTimeFormat = new Intl.DateTimeFormat('uk-UA', {
  timeZone: 'Europe/Kyiv',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** "15.11.2026, 10:22" in Kyiv time; an em dash for missing values. */
export function formatDateTime(iso: string | null | undefined) {
  return iso ? dateTimeFormat.format(new Date(iso)) : '—';
}

/**
 * Calendar date "2026-03-12" → "12.03.2026". Pure string work on purpose: going through
 * Date would shift the day in time zones west of UTC.
 */
export function formatCalendarDate(isoDate: string) {
  const [year, month, day] = isoDate.split('-');
  return `${day}.${month}.${year}`;
}

/** "Гук Олег Вікторович" → "Гук О.В.": the surname and initials, as on the documents. */
export function shortName(fullName: string) {
  const [surname = '', ...rest] = fullName.trim().split(/\s+/);
  // Initials may come typed already, together («О.В.») or apart («О. В.»): each counts as a name.
  const names = rest.flatMap((part) => part.split('.')).filter(Boolean);
  const initials = names.map((name) => `${name[0]!.toLocaleUpperCase('uk')}.`).join('');
  return initials ? `${surname} ${initials}` : surname;
}

/** 2750 → «2 750,00»: thousands apart, as sums are shown everywhere (2026-11-19). */
export const formatAmountInput = (amount: number) =>
  amount.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * What was typed, tidied up the same way once the field is left: «2750» → «2 750,00». Left
 * as typed when it is not a sum in kopecks, so the error names the problem.
 */
export function tidyAmount(typed: string) {
  const value = Number(typed.replace(/\s/g, '').replace(',', '.'));
  const inKopecks = Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
  return typed.trim() !== '' && Number.isFinite(value) && value > 0 && inKopecks
    ? formatAmountInput(value)
    : typed;
}

/** A sum as typed, for the running total; 0 until it is one. */
export function typedAmount(typed: unknown) {
  const value = Number(
    String(typed ?? '')
      .replace(/\s/g, '')
      .replace(',', '.'),
  );
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Gas flow, m³/h (2026-12-10): always with a decimal part, as «4,0 м³/год», «2,5», «12,375»;
 * the decimals given are kept.
 */
export function formatGasFlow(value: number, unit = true) {
  const [whole, fraction] = String(value).split('.');
  return `${whole},${fraction ?? '0'}${unit ? ' м³/год' : ''}`;
}
