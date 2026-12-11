/** What an empty phone field shows once focused (2026-12-10). */
export const PHONE_PREFIX = '+380 ';

/**
 * A Ukrainian phone as it is typed or pasted (2026-12-10): «+380 67 123 45 67». Any common
 * notation is taken («067…», «+38 (067)…», «67…»); more than nine digits after the code are
 * dropped. While the code itself is erased («+38», «+3») it is left alone, so it can be cleared.
 * The server still checks the number and stores it as «+380671234567».
 */
export function maskPhone(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (digits === '') return '';
  if (digits.length < 3 && '380'.startsWith(digits)) return `+${digits}`;
  let national = digits.startsWith('380') ? digits.slice(3) : digits;
  // A number never starts with 0 after the code: it is the national «0» typed out of habit
  // («067…»), also right after the «+380 » the field shows.
  if (national.startsWith('0')) national = national.slice(1);
  national = national.slice(0, 9);
  const groups = [
    national.slice(0, 2),
    national.slice(2, 5),
    national.slice(5, 7),
    national.slice(7, 9),
  ].filter(Boolean);
  return ['+380', ...groups].join(' ');
}
