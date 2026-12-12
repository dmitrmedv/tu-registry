import { Highlight } from '../Highlight';
import { SHORT_TEXT_MAX, shortenText } from './shortenText';

/** `query`: the searched text, marked in what is shown (the registry, 2026-12-12). */
type Props = { text: string; max?: number; query?: string };

/**
 * A long text — an address past 500 characters (2026-12-05) — shortened with «…», all of it in
 * the hover hint, like a button's. Screen readers read all of it.
 */
export function ShortText({ text, max = SHORT_TEXT_MAX, query }: Props) {
  const short = shortenText(text, max);
  if (short === text) return <Highlight text={text} query={query} />;
  return (
    <span title={text}>
      <span aria-hidden="true">
        <Highlight text={short} query={query} />
      </span>
      <span className="visually-hidden">{text}</span>
    </span>
  );
}
