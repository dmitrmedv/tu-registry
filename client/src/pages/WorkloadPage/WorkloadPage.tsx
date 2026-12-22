import {
  canAssignEngineers,
  DUE_SOON_DAYS,
  type WorkloadCountsDto,
  type WorkloadItemDto,
} from '@tu-registry/shared';
import clsx from 'clsx';
import { Link } from 'react-router';
import { useCurrentUser } from '@/features/auth';
import { tuWarningText, useWorkload } from '@/features/processing';
import { formatCalendarDate } from '@/shared/lib/format';
import { PROCESSING_STAGE_LABELS } from '@/shared/lib/labels';
import { Alert, Badge, LoadFailed, Spinner, Table } from '@/shared/ui';
import pageStyles from '../page.module.scss';
import styles from './WorkloadPage.module.scss';

const COLUMNS: [keyof WorkloadCountsDto, string][] = [
  ['inWork', 'В роботі'],
  ['paused', 'Призупинено'],
  ['overdue', 'Прострочено'],
  ['dueSoon', 'Строк спливає'],
  ['preparedThisMonth', 'Підготовлено за місяць'],
];

/** Days left on the TU's clock, as the engineer reads it. */
function DaysLeft({ tu }: { tu: WorkloadItemDto['tu'] }) {
  if (tu.paused) return <Badge tone="info">призупинено</Badge>;
  if (tu.overdueBy > 0) return <Badge tone="danger">прострочено на {tu.overdueBy} роб. дн.</Badge>;
  return <>{tu.remaining} роб. дн.</>;
}

/**
 * The ВТВ's trackers (decision 104, stage 4, 2026-12-19): how many applications wait for TU,
 * are paused, overdue or about to be, and how many TU were prepared this month; the head of the
 * ВТВ sees them by engineer. The server counts them now, by the current calendar.
 */
export function WorkloadPage() {
  const user = useCurrentUser();
  const workload = useWorkload();
  const head = canAssignEngineers(user.role);

  if (workload.isPending) return <Spinner label="Завантаження трекерів…" />;
  if (workload.isError) {
    return <LoadFailed error={workload.error} onRetry={() => workload.refetch()} />;
  }
  const { counts, byEngineer, items } = workload.data;
  // Stage 5: 5, 2 and 1 working days before the end of the term; the overdue ones too.
  const warned = items.filter((item) => item.warning !== null || item.tu.overdueBy > 0);
  const tiles: { key: keyof WorkloadCountsDto; label: string; to?: string; danger?: boolean }[] = [
    { key: 'inWork', label: 'В роботі' },
    ...(head
      ? [{ key: 'unassigned' as const, label: 'Не розподілено', to: '/registry?assignee=none' }]
      : []),
    { key: 'paused', label: 'Призупинено (чекаємо документи)' },
    { key: 'overdue', label: 'Прострочено', danger: counts.overdue > 0 },
    { key: 'dueSoon', label: `Строк спливає (≤ ${DUE_SOON_DAYS} роб. дн.)` },
    { key: 'preparedThisMonth', label: 'ТУ підготовлено цього місяця' },
  ];

  return (
    <section className={pageStyles.wide}>
      <div className={pageStyles.header}>
        <h1>Трекери</h1>
      </div>
      {warned.length > 0 && (
        <div className={styles.section}>
          <h2>Попередження</h2>
          <Alert variant="warning">
            <ul className={styles.warnings}>
              {warned.map((item) => (
                <li key={item.id}>
                  <Link to={`/applications/${item.id}`}>{item.regNumber}</Link> {item.customer}
                  {head && `, ${item.assigneeName ?? 'виконавця не призначено'}`}:{' '}
                  {item.tu.overdueBy > 0
                    ? `строк видачі ТУ минув, прострочено на ${item.tu.overdueBy} роб. дн.`
                    : tuWarningText(item.tu)}
                </li>
              ))}
            </ul>
          </Alert>
        </div>
      )}
      <ul className={styles.tiles} aria-label="Показники">
        {tiles.map(({ key, label, to, danger }) => {
          const content = (
            <>
              <span className={styles.value}>{counts[key]}</span>
              <span className={styles.label}>{label}</span>
            </>
          );
          return (
            <li key={key} aria-label={`${label}: ${counts[key]}`}>
              {to ? (
                <Link to={to} className={clsx(styles.tile, danger && styles.danger)}>
                  {content}
                </Link>
              ) : (
                <div className={clsx(styles.tile, danger && styles.danger)}>{content}</div>
              )}
            </li>
          );
        })}
      </ul>

      {head && byEngineer.length > 0 && (
        <div className={styles.section}>
          <h2>За виконавцями</h2>
          <Table caption="За виконавцями">
            <thead>
              <tr>
                <th scope="col">Виконавець</th>
                {COLUMNS.map(([key, label]) => (
                  <th key={key} scope="col" className={styles.number}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {byEngineer.map((row) => (
                <tr key={row.engineerId ?? 'none'}>
                  <th scope="row">{row.engineerName ?? 'Не призначено'}</th>
                  {COLUMNS.map(([key]) => (
                    <td key={key} className={styles.number}>
                      {row[key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}

      <div className={styles.section}>
        <h2>Строки ТУ</h2>
        {items.length === 0 ? (
          <p className={pageStyles.muted}>Заяв, що чекають на ТУ, немає.</p>
        ) : (
          <Table caption="Строки ТУ">
            <thead>
              <tr>
                <th scope="col">№</th>
                <th scope="col">Замовник</th>
                {head && <th scope="col">Виконавець</th>}
                <th scope="col">Стан</th>
                <th scope="col">Строк до</th>
                <th scope="col">Залишилось</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <Link to={`/applications/${item.id}`}>{item.regNumber}</Link>
                  </td>
                  <td>{item.customer}</td>
                  {head && <td>{item.assigneeName ?? 'Не призначено'}</td>}
                  <td>{PROCESSING_STAGE_LABELS[item.stage]}</td>
                  <td>{item.tu.dueDate ? formatCalendarDate(item.tu.dueDate) : '—'}</td>
                  <td>
                    <DaysLeft tu={item.tu} />
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
    </section>
  );
}
