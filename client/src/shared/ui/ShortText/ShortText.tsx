import { SHORT_TEXT_MAX, shortenText } from './shortenText';

type Props = { text: string; max?: number };

/**
 * A long text — an address past 500 characters (2026-12-05) — shortened with «…», all of it in
 * the hover hint, like a button's. Screen readers read all of it.
 */
export function ShortText({ text, max = SHORT_TEXT_MAX }: Props) {
  const short = shortenText(text, max);
  if (short === text) return <>{text}</>;
  return (
    <span title={text}>
      <span aria-hidden="true">{short}</span>
      <span className="visually-hidden">{text}</span>
    </span>
  );
}
