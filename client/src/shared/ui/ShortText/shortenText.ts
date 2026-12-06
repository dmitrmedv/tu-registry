/** How much of a long text is shown (2026-12-05): about two lines of the card's header. */
export const SHORT_TEXT_MAX = 120;

/**
 * «Одеська обл., …, 5123755800:01:002:5002…»: a text past `max` characters cut at the last
 * comma (else space) that fits, with «…»; a shorter one as it is.
 */
export function shortenText(text: string, max = SHORT_TEXT_MAX) {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const comma = head.lastIndexOf(',');
  const space = head.lastIndexOf(' ');
  // A cut too early would hide more than it shows: then at the limit itself.
  const at = comma > max / 2 ? comma : space > max / 2 ? space : max;
  return `${head.slice(0, at).trimEnd()}…`;
}
