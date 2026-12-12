import clsx from 'clsx';
import type { ReactNode } from 'react';
import styles from './DataList.module.scss';

type Props = {
  children: ReactNode;
  /**
   * `auto`: the label column as wide as the longest label (outside the card's tabs).
   * `fixed`: the same label column and gap in every list, longer labels wrap (agreed
   * 2026-11-17 for «Заява» and «ТУ»; every tab of the card since 2026-12-12, the response
   * too), so the tabs look alike and lists side by side and one under another line up.
   */
  labels?: 'auto' | 'fixed';
};

/** Label–value rows of a card tab: the label muted on the left, the value bold on the right. */
export function DataList({ children, labels = 'auto' }: Props) {
  return <dl className={clsx(styles.list, labels === 'fixed' && styles.fixed)}>{children}</dl>;
}

/**
 * One row. A row with nothing entered is not shown at all (2026-12-11; it was a dash before):
 * `null`, `undefined`, `false` or an empty string.
 */
export function DataRow({ label, children }: { label: string; children?: ReactNode }) {
  if (children === null || children === undefined || children === false || children === '') {
    return null;
  }
  return (
    <div className={styles.row}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
