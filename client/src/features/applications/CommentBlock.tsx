import { useId } from 'react';
import styles from './ApplicationDetails.module.scss';

/**
 * A comment under a card's rows (mock-up of 2026-12-10): a title and the text in a thin box,
 * the line breaks kept, a long one scrolling inside. The application's and the TU's (2026-12-12).
 */
export function CommentBlock({ text }: { text: string }) {
  const titleId = useId();
  return (
    <section className={styles.comment} aria-labelledby={titleId}>
      <h3 id={titleId} className={styles.commentTitle}>
        Коментар
      </h3>
      <p className={styles.commentText}>{text}</p>
    </section>
  );
}
