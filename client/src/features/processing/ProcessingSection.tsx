import { type ApplicationDto, type TimelineEventDto, tuWarningLevel } from '@tu-registry/shared';
import { type ReactNode, useId } from 'react';
import { formatCalendarDate } from '@/shared/lib/format';
import { Alert, LoadFailed, Spinner } from '@/shared/ui';
import styles from './processing.module.scss';
import { ProcessingTimeline } from './ProcessingTimeline';
import { useProcessing } from './queries';
import { tuWarningText } from './tuWarning';

type Props = {
  app: ApplicationDto;
  /** Opens the event's document in the card. */
  onSelectEvent?: (event: TimelineEventDto) => void;
  /** Centred above the title (e.g. «Історія змін»). */
  toolbar?: ReactNode;
};

/** «Історія опрацювання» of the card: the documents of the application, in the order made. */
export function ProcessingSection({ app, onSelectEvent, toolbar }: Props) {
  const processing = useProcessing(app.id);
  const titleId = useId();

  return (
    <section className={styles.panel} aria-labelledby={titleId}>
      {toolbar && <div className={styles.toolbar}>{toolbar}</div>}
      <h2 id={titleId} className={styles.heading}>
        Історія опрацювання
      </h2>
      {processing.isPending ? (
        <Spinner label="Завантаження історії опрацювання…" />
      ) : processing.isError ? (
        <LoadFailed error={processing.error} onRetry={() => processing.refetch()} />
      ) : (
        <ProcessingTimeline events={processing.data.events} onSelect={onSelectEvent} />
      )}
    </section>
  );
}

/**
 * The TU's term in the card (stage 5, 2026-12-19): a warning from 5 working days left, an error
 * once it has passed; nothing while paused, when done or for an annulled application. In the
 * card's title, on its right (mock-up of 2026-12-19).
 */
export function TuDeadlineNotice({ app }: { app: ApplicationDto }) {
  const processing = useProcessing(app.id);
  if (!processing.data) return null;
  const { deadlines } = processing.data;
  const { tu } = deadlines;
  if (!deadlines.tracked || app.status !== 'ACTIVE' || tu.done || tu.paused) return null;
  if (tu.overdueBy > 0) {
    return (
      <Alert variant="error">
        Строк видачі ТУ минув{tu.dueDate ? ` ${formatCalendarDate(tu.dueDate)}` : ''}: прострочено
        на {tu.overdueBy} роб. дн.
      </Alert>
    );
  }
  if (!tuWarningLevel(tu)) return null;
  return <Alert variant="warning">{tuWarningText(tu)}</Alert>;
}
