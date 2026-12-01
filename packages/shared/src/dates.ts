const kyivDateParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Kyiv',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Calendar date in Kyiv as "YYYY-MM-DD", independent of the machine's time zone.
 * The same implementation runs on the server (authoritative) and in the browser (hints).
 */
const MONTH_NAMES = [
  'січень',
  'лютий',
  'березень',
  'квітень',
  'травень',
  'червень',
  'липень',
  'серпень',
  'вересень',
  'жовтень',
  'листопад',
  'грудень',
];

/** A calendar month as "YYYY-MM" (what <input type="month"> gives). */
export const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** "2026-11" → «листопад 2026»; anything else as it is. */
export function formatMonth(month: string) {
  if (!MONTH_PATTERN.test(month)) return month;
  const [year, number] = month.split('-');
  return `${MONTH_NAMES[Number(number) - 1]} ${year}`;
}

export function kyivCalendarDate(now: Date = new Date()) {
  const parts = Object.fromEntries(kyivDateParts.formatToParts(now).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const utcDay = (isoDate: string) => Date.parse(`${isoDate}T00:00:00Z`);

/** "YYYY-MM-DD" plus `days` calendar days. */
export function addCalendarDays(isoDate: string, days: number) {
  return new Date(utcDay(isoDate) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Calendar days from `from` to `to` ("YYYY-MM-DD"); negative when `to` is earlier. */
export function calendarDaysBetween(from: string, to: string) {
  return Math.round((utcDay(to) - utcDay(from)) / DAY_MS);
}
