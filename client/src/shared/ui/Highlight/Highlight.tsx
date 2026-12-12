import type { ReactNode } from 'react';
import styles from './Highlight.module.scss';

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The text with every occurrence of `query` marked (2026-12-12): case ignored and the text
 * matched literally, as the registry's search does on the server, so what is marked is what
 * the row was found by.
 */
export function Highlight({ text, query }: { text: string; query: string | undefined }): ReactNode {
  const needle = query?.trim();
  if (!needle) return text;
  const parts = text.split(new RegExp(`(${escapeRegex(needle)})`, 'giu'));
  if (parts.length === 1) return text;
  // split() with a group puts the matches at the odd places.
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <mark key={index} className={styles.mark}>
        {part}
      </mark>
    ) : (
      part
    ),
  );
}
