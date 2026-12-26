import {
  type TablePreferences,
  DUE_SOON_DAYS,
  PRE_TU_STATUS_LABELS,
  VTV_BOARD_STATUSES,
  type VtvBoardRowDto,
  type VtvBoardStatus,
} from '@tu-registry/shared';
import clsx from 'clsx';
import { useCallback, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useTablePreferences } from '@/features/preferences';
import { useCurrentUser } from '@/features/auth';
import { useVtvBoard } from '@/features/processing';
import { formatCalendarDate, shortName } from '@/shared/lib/format';
import {
  Badge,
  DataTable,
  type DataTableColumn,
  LoadFailed,
  SelectField,
  Spinner,
  TextField,
} from '@/shared/ui';
import pageStyles from '../page.module.scss';
import styles from './VtvDashboardPage.module.scss';

type Row = VtvBoardRowDto;

// One wording with the registry's «Стан» (2026-12-20).
const VTV_STATUS_LABELS: Record<VtvBoardStatus, string> = {
  ...PRE_TU_STATUS_LABELS,
  PREPARED: 'Підготовлені',
};

const STATUS_TONES: Record<VtvBoardStatus, 'neutral' | 'info' | 'success' | 'danger'> = {
  UNASSIGNED: 'neutral',
  IN_WORK: 'info',
  AGREEMENT: 'info',
  OVERDUE: 'danger',
  CLARIFICATION: 'neutral',
  PREPARED: 'success',
};

/**
 * Close to the term, the clock running («Прострочено» is a status): ≤ 5 and ≤ 2 working days
 * left (mock-up of 2026-12-20, 257:324), each counting what it says, so ≤ 5 holds ≤ 2 too.
 */
const URGENT_TILE_DAYS = 2;
const DEADLINES = { soon: DUE_SOON_DAYS, urgent: URGENT_TILE_DAYS } as const;
type Deadline = keyof typeof DEADLINES;
const isDue = (row: Row, days: number) =>
  row.status !== 'PREPARED' &&
  !!row.tu &&
  !row.tu.paused &&
  row.tu.overdueBy === 0 &&
  row.tu.remaining <= days;

/**
 * The figures as the mock-up words them (2026-12-20), coloured as the rows they count, so they
 * read as the table's legend; none for a zero.
 */
type TileTone = 'danger' | 'urgent' | 'warning' | 'paused' | 'info' | 'success' | undefined;
const TILE_LABELS: Record<VtvBoardStatus, string> = {
  UNASSIGNED: 'без виконавця',
  IN_WORK: 'в роботі',
  AGREEMENT: 'на узгодженні',
  OVERDUE: 'прострочено',
  CLARIFICATION: 'уточнення даних',
  PREPARED: 'підготовлені',
};
const TILE_TONES: Record<VtvBoardStatus, TileTone> = {
  UNASSIGNED: 'danger',
  IN_WORK: 'info',
  AGREEMENT: 'info',
  OVERDUE: 'danger',
  CLARIFICATION: 'paused',
  PREPARED: 'success',
};

type SortKey = 'regNumber' | 'regDate' | 'address' | 'customer' | 'assignee' | 'days' | 'status';
type Sort = { key: SortKey; desc: boolean };
const SORT_KEYS: SortKey[] = [
  'regNumber',
  'regDate',
  'address',
  'customer',
  'assignee',
  'days',
  'status',
];

/** The most urgent first: running by days left (overdue first), then paused, then prepared. */
const daysValue = (row: Row) =>
  !row.tu
    ? Number.POSITIVE_INFINITY
    : row.status === 'PREPARED'
      ? 1_000_000 + row.tu.used
      : row.tu.paused
        ? 100_000 + row.tu.remaining
        : row.tu.remaining;

const text = (a: string, b: string) => a.localeCompare(b, 'uk', { numeric: true });
const COMPARE: Record<SortKey, (a: Row, b: Row) => number> = {
  regNumber: (a, b) => a.regDate.localeCompare(b.regDate) || text(a.regNumber, b.regNumber),
  regDate: (a, b) => a.regDate.localeCompare(b.regDate),
  address: (a, b) => text(a.address, b.address),
  customer: (a, b) => text(a.customer, b.customer),
  assignee: (a, b) =>
    // The unassigned last.
    Number(!a.assignment) - Number(!b.assignment) ||
    text(a.assignment?.engineerName ?? '', b.assignment?.engineerName ?? ''),
  days: (a, b) => daysValue(a) - daysValue(b),
  status: (a, b) => VTV_BOARD_STATUSES.indexOf(a.status) - VTV_BOARD_STATUSES.indexOf(b.status),
};

function parseSort(value: string | null): Sort {
  const desc = value?.startsWith('-') ?? false;
  const key = (desc ? value!.slice(1) : value) as SortKey;
  return SORT_KEYS.includes(key) ? { key, desc } : { key: 'days', desc: false };
}

/** The executor as «Гук О.В.» on the dashboard (asked 2026-12-19). */
const assigneeOf = (row: Row) => (row.assignment ? shortName(row.assignment.engineerName) : null);

/**
 * The row's colour (2026-12-19): the TU prepared — green; past the term — pale pink; paused —
 * yellow; 5 working days left or fewer — orange, as in the card (2026-12-26); in work — blue. «Не розписано» stays white
 * until the term makes it pink or orange.
 */
type RowTone = 'prepared' | 'overdue' | 'paused' | 'urgent' | 'inWork' | 'none';
function rowTone(row: Row): RowTone {
  if (row.status === 'PREPARED' || !row.tu) return 'prepared';
  if (row.tu.paused) return 'paused';
  if (row.tu.overdueBy > 0) return 'overdue';
  if (row.tu.remaining <= DUE_SOON_DAYS) return 'urgent';
  return row.status === 'IN_WORK' || row.status === 'AGREEMENT' ? 'inWork' : 'none';
}
const ROW_TONES: Record<RowTone, string | undefined> = {
  prepared: styles.prepared,
  overdue: styles.overdue,
  paused: styles.paused,
  urgent: styles.urgent,
  inWork: styles.inWork,
  none: undefined,
};

/** Moves `id` to `targetId`'s place: after it when moved right, before it when moved left. */
function moved(order: string[], id: string, targetId: string) {
  const right = order.indexOf(id) < order.indexOf(targetId);
  const next = order.filter((value) => value !== id);
  next.splice(next.indexOf(targetId) + (right ? 1 : 0), 0, id);
  return next;
}
const orderOf = (columns: DataTableColumn<Row>[]) => columns.map((column) => column.id);

/** Days left on the TU's clock, as on the trackers. */
function DaysLeft({ row }: { row: Row }) {
  if (!row.tu) {
    return <span className={styles.muted}>ТУ від {formatCalendarDate(row.tuDate ?? '')}</span>;
  }
  // Prepared: in how many working days of the term (2026-12-19), red when late.
  if (row.status === 'PREPARED') {
    return (
      <span
        className={row.tu.overdueBy > 0 ? styles.overdueDays : undefined}
        title={`ТУ від ${formatCalendarDate(row.tuDate ?? '')}`}
      >
        за {row.tu.used} з {row.tu.norm} роб. дн.
      </span>
    );
  }
  // Paused: no days left, as in the card (2026-12-26); only days already lost are told.
  if (row.tu.paused) {
    const late = row.tu.overdueBy > 0 ? ` (-${row.tu.overdueBy} роб. дн.)` : '';
    return <Badge tone="info">на паузі{late}</Badge>;
  }
  // Past the term: the days as a negative number; «Прострочено» is the status (2026-12-19).
  if (row.tu.overdueBy > 0)
    return <span className={styles.overdueDays}>-{row.tu.overdueBy} роб. дн.</span>;
  return <>{row.tu.remaining} роб. дн.</>;
}

/**
 * The head of the ВТВ's home page (2026-12-19): the state of the applications in the ВТВ's
 * work, then all of them with the TU prepared in the chosen year — sorted and filtered here,
 * the filters kept in the address. The executor is chosen from the table.
 */
export function VtvDashboardPage() {
  const [params, setParams] = useSearchParams();
  const yearParam = Number(params.get('year')) || undefined;
  const board = useVtvBoard(yearParam);
  // An engineer's home (2026-12-19): the same page with their own applications only — no
  // executor to show or filter by.
  const own = useCurrentUser().role === 'ENGINEER';
  // Moved and resized columns follow the user to any computer, as in the registry.
  const [layout, setLayout] = useState<TablePreferences>({ visible: {}, widths: {}, order: [] });
  const { persist } = useTablePreferences('vtvBoard', { current: layout, apply: setLayout });
  const changeLayout = useCallback(
    (changes: Partial<TablePreferences>) =>
      setLayout((current) => {
        const next = { ...current, ...changes };
        persist(next);
        return next;
      }),
    [persist],
  );
  const navigate = useNavigate();

  const status = (params.get('status') ?? '') as VtvBoardStatus | '';
  const deadlineParam = params.get('deadline') ?? '';
  const deadline: Deadline | '' = deadlineParam in DEADLINES ? (deadlineParam as Deadline) : '';
  const assignee = params.get('assignee') ?? '';
  const query = params.get('q') ?? '';
  const sort = parseSort(params.get('sort'));

  const update = (changes: Record<string, string | null>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );

  const rows = useMemo(() => board.data?.rows ?? [], [board.data]);
  const shown = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('uk');
    const filtered = rows.filter(
      (row) =>
        (!status || row.status === status) &&
        (!deadline || isDue(row, DEADLINES[deadline])) &&
        (!assignee ||
          (assignee === 'none' ? !row.assignment : row.assignment?.engineerId === assignee)) &&
        (!needle ||
          [row.regNumber, row.customer, row.address].some((value) =>
            value.toLocaleLowerCase('uk').includes(needle),
          )),
    );
    const compare = COMPARE[sort.key];
    return filtered.sort((a, b) => (sort.desc ? -1 : 1) * compare(a, b) || COMPARE.days(a, b));
  }, [rows, status, deadline, assignee, query, sort.key, sort.desc]);

  const columns = useMemo<DataTableColumn<Row>[]>(() => {
    const sortable = (
      key: SortKey,
      label: string,
    ): Pick<DataTableColumn<Row>, 'header' | 'headerProps'> => {
      const direction = sort.key === key ? (sort.desc ? 'descending' : 'ascending') : undefined;
      return {
        headerProps: { 'aria-sort': direction ?? 'none' },
        header: (
          <button
            type="button"
            className={styles.sortButton}
            onClick={() =>
              update({ sort: direction === 'ascending' ? `-${key}` : key === 'days' ? null : key })
            }
          >
            <span className={styles.sortLabel}>{label}</span>
            <span aria-hidden="true" className={styles.sortIcon}>
              {direction === 'ascending' ? '▲' : direction === 'descending' ? '▼' : '↕'}
            </span>
          </button>
        ),
      };
    };
    return [
      {
        id: 'regNumber',
        label: '№',
        size: 120,
        minSize: 90,
        fixed: true,
        align: 'center',
        ...sortable('regNumber', '№'),
        cell: (row) => <span className={styles.number}>{row.regNumber}</span>,
      },
      {
        id: 'regDate',
        label: 'Дата реєстрації',
        size: 130,
        align: 'center',
        ...sortable('regDate', 'Дата реєстрації'),
        cell: (row) => formatCalendarDate(row.regDate),
      },
      {
        id: 'address',
        label: 'Адреса',
        size: 240,
        wrap: true,
        ...sortable('address', 'Адреса'),
        cell: (row) => row.address,
      },
      {
        id: 'customer',
        label: 'Замовник',
        size: 220,
        wrap: true,
        ...sortable('customer', 'Замовник'),
        cell: (row) => row.customer,
      },
      {
        id: 'assignee',
        label: 'Виконавець',
        size: 190,
        wrap: true,
        ...sortable('assignee', 'Виконавець'),
        // Plain text: the executor is chosen in the card (2026-12-19).
        cell: (row) => assigneeOf(row) ?? <span className={styles.muted}>Не призначено</span>,
      },
      {
        id: 'days',
        label: 'До кінця строку',
        size: 170,
        wrap: true,
        align: 'center',
        ...sortable('days', 'До кінця строку'),
        cell: (row) => <DaysLeft row={row} />,
      },
      {
        id: 'status',
        label: 'Статус',
        size: 170,
        align: 'center',
        ...sortable('status', 'Статус'),
        cell: (row) => (
          <Badge tone={STATUS_TONES[row.status]}>
            <strong className={styles.status}>{VTV_STATUS_LABELS[row.status]}</strong>
          </Badge>
        ),
      },
    ];
    // `update` only writes the address; the columns follow the sort.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort.key, sort.desc]);

  // The saved order first (ids still known), then any column added since; «№» stays first.
  const ordered = useMemo(() => {
    const shown = own ? columns.filter((column) => column.id !== 'assignee') : columns;
    const byId = new Map(shown.map((column) => [column.id, column]));
    const saved = layout.order.filter((id) => byId.has(id) && id !== 'regNumber');
    const rest = shown.filter((column) => column.id !== 'regNumber' && !saved.includes(column.id));
    return [byId.get('regNumber')!, ...saved.map((id) => byId.get(id)!), ...rest];
  }, [columns, layout.order, own]);

  if (board.isPending) return <Spinner label="Завантаження дашборда…" />;
  if (board.isError) return <LoadFailed error={board.error} onRetry={() => board.refetch()} />;

  const { year } = board.data;
  const countOf = (value: VtvBoardStatus) => rows.filter((row) => row.status === value).length;
  type Tile = {
    key: string;
    label: string;
    /** For screen readers: what the short label leaves out. */
    name: string;
    value: number;
    pressed: boolean;
    onClick: () => void;
    tone: TileTone;
  };
  const statusTile = (value: VtvBoardStatus): Tile => ({
    key: value,
    label: TILE_LABELS[value],
    name: value === 'PREPARED' ? `Підготовлені за ${year} рік` : VTV_STATUS_LABELS[value],
    value: countOf(value),
    pressed: status === value && !deadline,
    tone: TILE_TONES[value],
    onClick: () => update({ status: status === value ? null : value, deadline: null }),
  });
  const deadlineTile = (key: Deadline, tone: TileTone): Tile => ({
    key,
    label: `<= ${DEADLINES[key]} роб. дн.`,
    name: `Строк спливає (≤ ${DEADLINES[key]} роб. дн.)`,
    value: rows.filter((row) => isDue(row, DEADLINES[key])).length,
    pressed: deadline === key,
    tone,
    onClick: () => update({ deadline: deadline === key ? null : key, status: null }),
  });
  // In the mock-up's order: the statuses in work, the terms closing in, then past and done.
  // «без виконавця» for the head only: an engineer assigns nobody (2026-12-20).
  const tiles: Tile[] = [
    ...VTV_BOARD_STATUSES.filter(
      (value) => value !== 'OVERDUE' && value !== 'PREPARED' && !(own && value === 'UNASSIGNED'),
    ).map(statusTile),
    deadlineTile('soon', 'warning'),
    deadlineTile('urgent', 'urgent'),
    statusTile('OVERDUE'),
    statusTile('PREPARED'),
  ];

  const engineers = new Map<string, string>();
  for (const row of rows) {
    if (row.assignment) engineers.set(row.assignment.engineerId, assigneeOf(row)!);
  }
  const thisYear = new Date().getFullYear();
  const years = Array.from(new Set([thisYear, year, thisYear - 1, thisYear - 2])).sort(
    (a, b) => b - a,
  );

  return (
    <section className={pageStyles.wide}>
      {/* No title on the page (asked 2026-12-20): for screen readers only. */}
      <h1 className="visually-hidden">{own ? 'Мої заяви' : 'Дашборд ВТВ'}</h1>

      <ul className={styles.tiles} aria-label="Стан заяв">
        {/* «всього заяв» (2026-12-20): the applications of the year; a click clears every filter. */}
        <li className={styles.tileItem}>
          <button
            type="button"
            className={styles.tile}
            aria-label={`Всього заяв за ${year} рік: ${board.data.total}. Скинути фільтри`}
            onClick={() => update({ status: null, deadline: null, assignee: null, q: null })}
          >
            <span className={styles.value}>{board.data.total}</span>
            <span className={styles.label}>всього заяв</span>
          </button>
        </li>
        {tiles.map((tile) => (
          <li key={tile.key} className={styles.tileItem}>
            <button
              type="button"
              className={clsx(
                styles.tile,
                // «Без виконавця» red always (asked 2026-12-20); the rest only when not zero.
                (tile.value > 0 || tile.key === 'UNASSIGNED') && tile.tone && styles[tile.tone],
              )}
              aria-pressed={tile.pressed}
              aria-label={`${tile.name}: ${tile.value}`}
              onClick={tile.onClick}
            >
              <span className={styles.value}>{tile.value}</span>
              <span className={styles.label}>{tile.label}</span>
            </button>
          </li>
        ))}
      </ul>

      <div className={styles.filters}>
        <TextField
          className={styles.search}
          label="Пошук"
          placeholder="Номер, замовник або адреса"
          value={query}
          onChange={(e) => update({ q: e.target.value })}
        />
        {/* No «Статус» list (2026-12-20): the figures above filter by status. */}
        {!own && (
          <SelectField
            className={styles.assignee}
            label="Виконавець"
            options={[
              { value: '', label: 'Усі' },
              { value: 'none', label: 'Не призначено' },
              ...[...engineers]
                .sort(([, a], [, b]) => text(a, b))
                .map(([value, label]) => ({ value, label })),
            ]}
            value={assignee}
            onChange={(e) => update({ assignee: e.target.value })}
          />
        )}
        <SelectField
          className={styles.year}
          label="Рік"
          options={years.map((value) => ({ value: String(value), label: String(value) }))}
          value={String(year)}
          onChange={(e) =>
            update({ year: Number(e.target.value) === thisYear ? null : e.target.value })
          }
        />
        {/* No «Скинути» (2026-12-20): «всього заяв» above clears the filters. */}
      </div>

      {/* Not shown (asked 2026-12-20); told to screen readers. */}
      <p role="status" className="visually-hidden">
        Знайдено: {shown.length}
      </p>
      <DataTable
        caption="Заяви ВТВ"
        rows={shown}
        columns={ordered}
        getRowId={(row) => row.id}
        // The whole row opens the card (2026-12-19): Ctrl/Cmd+click or the middle button in a new
        // tab; from the keyboard, Enter on the focused row.
        rowProps={(row) => {
          const to = `/applications/${row.id}`;
          return {
            className: clsx(styles.row, ROW_TONES[rowTone(row)]),
            tabIndex: 0,
            onClick: (event) => {
              if (window.getSelection()?.toString()) return;
              if (event.metaKey || event.ctrlKey) window.open(to, '_blank', 'noopener');
              else navigate(to);
            },
            onAuxClick: (event) => {
              if (event.button === 1) window.open(to, '_blank', 'noopener');
            },
            onKeyDown: (event) => {
              if (event.key === 'Enter') navigate(to);
            },
          };
        }}
        widths={layout.widths}
        onWidthsChange={(widths) => changeLayout({ widths })}
        onColumnMove={(id, targetId) =>
          changeLayout({ order: moved(orderOf(ordered), id, targetId) })
        }
      />
    </section>
  );
}
