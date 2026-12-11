import clsx from 'clsx';
import { type ReactNode, useContext } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from '@/shared/ui';
import styles from './documents.module.scss';
import { TabToolsContext } from './tabTools';

type Pager = {
  /** The shown document's index in the list, from 0. */
  position: number;
  count: number;
  onMove: (index: number) => void;
  /** «Попередня відповідь», «Наступна відповідь». */
  previous: string;
  next: string;
};

type Props = {
  /** The shown document's name, «Відповідь № 125/01-15 від 16.03.2026»: for screen readers. */
  title: ReactNode;
  /** «Скасовано» and the like, beside the title. */
  badge?: ReactNode;
  /** Shown only when there is more than one document. */
  pager?: Pager;
  /** ＋ for the next document, where one may be added. */
  add?: ReactNode;
  /** The document's parts side by side (or one part alone). */
  split?: boolean;
  children: ReactNode;
};

/**
 * One document of a tab at a time (decision 91, 2026-12-11). What concerns every document of the
 * tab — «Скасовано», paging ‹ 2 з 3 › and ＋ — goes to the strip between the card's tabs and its panel; what
 * concerns one part is at that part's bottom. The document's name is not shown (the rows say it),
 * so every tab starts with its data where «Заява» does and switching tabs moves no text.
 */
export function PagedDocument({ title, badge, pager, add, split = false, children }: Props) {
  const slot = useContext(TabToolsContext);
  const paging = pager && pager.count > 1;
  const tools = (badge || paging || add) && (
    <div className={styles.pagedControls}>
      {badge && <span className={styles.pagedTitle}>{badge}</span>}
      {paging && (
        <div className={styles.pager}>
          <IconButton
            icon="chevronLeft"
            label={pager.previous}
            disabled={pager.position === 0}
            onClick={() => pager.onMove(pager.position - 1)}
          />
          <span className={styles.pagerCount} aria-live="polite">
            {pager.position + 1} з {pager.count}
          </span>
          <IconButton
            icon="chevronRight"
            label={pager.next}
            disabled={pager.position === pager.count - 1}
            onClick={() => pager.onMove(pager.position + 1)}
          />
        </div>
      )}
      {add}
    </div>
  );
  return (
    <div className={styles.paged}>
      {/* The name for screen readers only: the rows say it (2026-12-11). */}
      <h3 className="visually-hidden">{title}</h3>
      {slot
        ? tools && createPortal(tools, slot)
        : tools && <div className={styles.pagedHeader}>{tools}</div>}
      <div className={clsx(split ? styles.split : styles.pagedSingle, styles.pagedBody)}>
        {children}
      </div>
    </div>
  );
}
