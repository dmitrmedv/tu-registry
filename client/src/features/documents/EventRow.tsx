import type { ReactNode } from 'react';
import { Button, DataRow, IconButton } from '@/shared/ui';
import styles from './documents.module.scss';

type Props = {
  label: string;
  /** What was entered; nothing — the action in its place. */
  children?: ReactNode;
  /** The event as a verb: «Внести оплату», «Документи надійшли». */
  action: string;
  /** Absent for those who may not change the document: the value only, or no row. */
  onAction?: () => void;
};

const isEmpty = (value: ReactNode) =>
  value === null || value === undefined || value === false || value === '';

/**
 * A later event of a document (decision 90, 2026-12-11): what was entered with a small ✏️ to
 * correct it through the same action, or — before it happened — the action itself in its row.
 * The document's own data is changed by its ✏️ in the frame; events only here.
 */
export function EventRow({ label, children, action, onAction }: Props) {
  if (isEmpty(children)) {
    return onAction ? (
      <DataRow label={label}>
        <Button
          variant="ghost"
          size="sm"
          className={styles.eventAction}
          // The same short verb may stand in several rows: the row's name tells them apart.
          aria-label={`${action}: ${label}`}
          onClick={onAction}
        >
          {action}
        </Button>
      </DataRow>
    ) : null;
  }
  return (
    <DataRow label={label}>
      <span className={styles.eventValue}>
        <span>{children}</span>
        {onAction && (
          <IconButton
            icon="pencil"
            label={`Змінити: ${label}`}
            className={styles.eventEdit}
            onClick={onAction}
          />
        )}
      </span>
    </DataRow>
  );
}
