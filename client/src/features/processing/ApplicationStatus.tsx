import {
  type ApplicationDto,
  type DeadlineDto,
  type ProcessingDto,
  tuWarningLevel,
} from '@tu-registry/shared';
import clsx from 'clsx';
import { useState } from 'react';
import { canMarkDelivery } from '@/features/applications';
import { useCurrentUser } from '@/features/auth';
import { formatCalendarDate } from '@/shared/lib/format';
import { REGISTRY_STAGE_LABELS } from '@/shared/lib/labels';
import { Button, IconButton } from '@/shared/ui';
import styles from './ApplicationStatus.module.scss';
import { HandoverDialog } from './HandoverDialog';
import { useProcessing } from './queries';

type Status = ProcessingDto['status'];

/** What the registry's short names leave out: that it is the TU being worked on. */
const TITLES: Partial<Record<Status, string>> = {
  IN_WORK: 'ТУ в розробці',
  AGREEMENT: 'ТУ на узгодженні',
  OVERDUE: 'ТУ прострочено',
};

/** Why the clock stands, on hover over the paused state. */
const PAUSED_HINT = 'Видачу ТУ призупинено, доки замовник не надасть уточнюючі дані';

/**
 * The TU's term under the state, line by line; empty when nothing is awaited. Paused, the days
 * left say nothing until the documents come (2026-12-26): only days already lost are told.
 */
function termLines(tu: DeadlineDto): string[] {
  if (tu.done) return [];
  const left =
    tu.overdueBy > 0
      ? `Прострочено на ${tu.overdueBy} роб. дн.`
      : tu.remaining === 0
        ? 'Сьогодні останній день'
        : `Залишилось ${tu.remaining} роб. дн.`;
  if (tu.paused) {
    return [
      'Розробка ТУ призупинена',
      // Lost before the pause: the number stands still while it lasts. Short, to stay in a line.
      ...(tu.overdueBy > 0 ? [`Прострочено до паузи: ${tu.overdueBy} дн.`] : []),
    ];
  }
  const due = tu.dueDate && formatCalendarDate(tu.dueDate);
  return due ? [`${tu.overdueBy > 0 ? 'Строк був' : 'Строк'} до ${due}`, left] : [left];
}

/**
 * The colours of the ВТВ's dashboard: blue in work, orange when the term is near (5 working days
 * or fewer), yellow paused, red overdue, green from the TU on; grey while nobody has it.
 */
function toneOf(status: Status, tu: DeadlineDto, tracked: boolean) {
  if (status === 'OVERDUE') return styles.overdue;
  if (status === 'CLARIFICATION') return styles.paused;
  if (status !== 'UNASSIGNED' && status !== 'IN_WORK' && status !== 'AGREEMENT') {
    return styles.prepared;
  }
  if (tracked && tuWarningLevel(tu)) return styles.urgent;
  return status === 'UNASSIGNED' ? undefined : styles.inWork;
}

/**
 * The application's state on the right of the card's title (agreed 2026-12-26), always there:
 * before the TU with its term in working days, then the furthest stage. With the contract and the
 * invoice for the TU ready — whether the customer has them; the registrar marks it (2026-12-27). None for an annulled application: its badge says so.
 */
export function ApplicationStatus({ app }: { app: ApplicationDto }) {
  const processing = useProcessing(app.id);
  const user = useCurrentUser();
  const [marking, setMarking] = useState(false);
  if (!processing.data || app.status !== 'ACTIVE') return null;
  const { status, deadlines, handover } = processing.data;
  const term = deadlines.tracked ? termLines(deadlines.tu) : [];
  return (
    <div
      role="group"
      aria-label="Стан заяви"
      title={status === 'CLARIFICATION' ? PAUSED_HINT : undefined}
      className={clsx(styles.status, toneOf(status, deadlines.tu, deadlines.tracked))}
    >
      <p className={styles.title}>{TITLES[status] ?? REGISTRY_STAGE_LABELS[status]}</p>
      {term.map((line) => (
        <p key={line}>{line}</p>
      ))}
      {handover &&
        (handover.date ? (
          <div className={styles.handover}>
            <p>
              Передано замовнику на ознайомлення{' '}
              <span className={styles.date}>{formatCalendarDate(handover.date)}</span>
            </p>
            {canMarkDelivery(app, user) && (
              <IconButton
                icon="pencil"
                label="Змінити відмітку про передачу"
                onClick={() => setMarking(true)}
              />
            )}
          </div>
        ) : (
          <>
            <p>
              {handover.withInvoice
                ? 'Договір і рахунок готові до передачі'
                : 'Договір готовий до передачі'}
            </p>
            {canMarkDelivery(app, user) && (
              <Button size="sm" onClick={() => setMarking(true)}>
                Передано замовнику
              </Button>
            )}
          </>
        ))}
      {marking && handover && (
        <HandoverDialog app={app} handover={handover} onClose={() => setMarking(false)} />
      )}
    </div>
  );
}
