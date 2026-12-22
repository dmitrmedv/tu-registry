import {
  type ApplicationListItemDto,
  type ApplicationSort,
  parseRegNumber,
  parseRegNumberSearch,
  type RegNumberSearch,
  type SortField,
} from '@tu-registry/shared';
import clsx from 'clsx';
import { type MouseEvent, type ReactNode, useMemo } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useDepartments } from '@/features/departments';
import { ColumnFilter } from './ColumnFilter';
import type { ColumnFilters } from './columnFilters';
import { Badge, type ColumnWidths, DataTable, type DataTableColumn, Highlight } from '@/shared/ui';
import { REGISTRY_COLUMNS, type RegistryColumn } from './registryColumns';
import styles from './registry.module.scss';

type Row = ApplicationListItemDto;

type Props = {
  rows: Row[];
  /** The columns after «№», as the viewer chose them (see useRegistryColumns). */
  columns: RegistryColumn[];
  /** «№ реєстрації» shown (the viewer may hide it, 2026-11-22). */
  showNumber?: boolean;
  sort: ApplicationSort;
  onSort: (sort: ApplicationSort) => void;
  widths: ColumnWidths;
  onWidthsChange: (widths: ColumnWidths) => void;
  onColumnMove: (id: RegistryColumn['id'], targetId: RegistryColumn['id']) => void;
  /** The search box's text: the found pieces are marked (2026-12-12). */
  query?: string;
  /** The columns' header filters (2026-12-13). */
  filters?: ColumnFilters;
};

const contains = (text: string | null, needle: string) =>
  !!text && text.toLocaleLowerCase('uk').includes(needle);

/**
 * Where a row was found when nothing shown is marked (2026-12-12): the hidden columns that hold
 * the searched text, or the data the registry has no column for (the comment, the TU's and the
 * contracts' customer and address, older numbers). Null when a shown cell is marked.
 */
function matchHint(row: Row, query: string, shown: RegistryColumn[], byNumber: boolean) {
  const needle = query.trim().toLocaleLowerCase('uk');
  if (!needle || byNumber) return null;
  if (shown.some((column) => contains(column.searched?.(row) ?? null, needle))) return null;
  const shownIds = new Set(shown.map((column) => column.id));
  const hidden = REGISTRY_COLUMNS.filter(
    (column) => !shownIds.has(column.id) && contains(column.searched?.(row) ?? null, needle),
  );
  return hidden.length > 0
    ? `Збіг: ${hidden.map((column) => column.label).join(', ')}`
    : 'Збіг в інших даних заяви';
}

/**
 * Whether a row was found by its number: «15», «15т/26» or «15т/26-8» in the search box, read
 * as the server reads it (searchedNumber). The number is then marked whole.
 */
function foundByNumber(regNumber: string, searched: RegNumberSearch | null) {
  const number = searched && parseRegNumber(regNumber);
  if (!number || !searched) return false;
  return (
    number.seq === searched.seq &&
    (searched.year === undefined || number.year === searched.year) &&
    (searched.departmentCode === undefined || number.departmentCode === searched.departmentCode)
  );
}

/** Number and dates start from the newest; names start from А. A second click reverses. */
const NEWEST_FIRST: SortField[] = ['regNumber', 'regDate', 'lastResponseDate', 'tuDate'];

/** The header button and aria-sort of a column sorted on the server. */
function sortable(
  field: SortField,
  label: string,
  { sort, onSort }: Pick<Props, 'sort' | 'onSort'>,
  title?: string,
): Pick<DataTableColumn<Row>, 'header' | 'headerProps'> {
  const direction = sort === field ? 'ascending' : sort === `-${field}` ? 'descending' : undefined;
  const firstClick: ApplicationSort = NEWEST_FIRST.includes(field) ? `-${field}` : field;
  const next: ApplicationSort =
    direction === undefined ? firstClick : direction === 'ascending' ? `-${field}` : field;
  return {
    headerProps: { 'aria-sort': direction ?? 'none' },
    header: (
      <button
        type="button"
        className={styles.sortButton}
        title={title}
        onClick={() => onSort(next)}
      >
        <span className={styles.sortLabel}>{label}</span>
        <span aria-hidden="true" className={styles.sortIcon}>
          {direction === 'ascending' ? '▲' : direction === 'descending' ? '▼' : '↕'}
        </span>
      </button>
    ),
  };
}

/**
 * A click anywhere on a row opens the card; Ctrl/Cmd+click and the middle button open it in a
 * new tab. Mouse only: keyboard and screen-reader users get the link on the number. Clicks on
 * that link, and clicks that end a text selection, are left alone.
 */
function useRowOpener(registrySearch: string, registryPath: string) {
  const navigate = useNavigate();
  return (event: MouseEvent<HTMLTableRowElement>, to: string) => {
    if ((event.target as HTMLElement).closest('a, button')) return;
    if (window.getSelection()?.toString()) return;
    if (event.button === 1 || event.metaKey || event.ctrlKey) {
      window.open(to, '_blank', 'noopener');
      return;
    }
    if (event.button === 0) navigate(to, { state: { registrySearch, registryPath } });
  };
}

export function RegistryTable({
  rows,
  columns,
  showNumber = true,
  sort,
  onSort,
  widths,
  onWidthsChange,
  onColumnMove,
  query = '',
  filters = {},
}: Props) {
  // The card's "back to registry" link returns to exactly these filters.
  const { search, pathname } = useLocation();
  const openRow = useRowOpener(search, pathname);
  const { nameOf } = useDepartments();

  const tableColumns = useMemo<DataTableColumn<Row>[]>(() => {
    const searched = query ? parseRegNumberSearch(query) : null;
    // Found by the number: it is marked when «№» is shown; hidden, the hint names it.
    const hint = (row: Row) => {
      const byNumber = foundByNumber(row.regNumber, searched);
      const text =
        byNumber && !showNumber ? 'Збіг: № реєстрації' : matchHint(row, query, columns, byNumber);
      return text && <span className={styles.matchHint}>{text}</span>;
    };
    const rowLink = (row: Row, content: ReactNode, label?: string) => (
      <Link
        to={`/applications/${row.id}`}
        state={{ registrySearch: search, registryPath: pathname }}
        className={styles.rowLink}
        aria-label={label}
      >
        {content}
      </Link>
    );
    const annulled = (row: Row) =>
      row.status === 'ANNULLED' && (
        <>
          {' '}
          <Badge tone="danger">Анульовано</Badge>
        </>
      );
    return [
      ...(showNumber
        ? [
            {
              id: 'regNumber',
              label: '№',
              size: 130,
              minSize: 90,
              // «Анульовано» goes under the number rather than widening the column.
              wrap: true,
              // The row's link: always first.
              fixed: true,
              ...sortable('regNumber', '№', { sort, onSort }),
              cell: (row: Row) => (
                <>
                  {rowLink(
                    row,
                    <Highlight
                      text={row.regNumber}
                      query={foundByNumber(row.regNumber, searched) ? row.regNumber : undefined}
                    />,
                  )}
                  {annulled(row)}
                  {hint(row)}
                </>
              ),
            },
          ]
        : []),
      ...columns.map((column, index) => {
        const sorting = sortable(column.id, column.label, { sort, onSort }, column.title);
        const filter = filters[column.id];
        return {
          id: column.id,
          label: column.label,
          size: column.size,
          wrap: column.wrap,
          align: column.align,
          minSize: column.minSize,
          ...sorting,
          header: filter ? (
            <span className={styles.headerCell}>
              {sorting.header}
              <ColumnFilter label={column.title ?? column.label} active={filter.active}>
                {filter.render}
              </ColumnFilter>
            </span>
          ) : (
            sorting.header
          ),
          // «№» hidden (2026-11-22): the first column carries the link (the keyboard way to the
          // card) and «Анульовано».
          cell:
            showNumber || index > 0
              ? (row: Row) => column.cell(row, nameOf, query)
              : (row: Row) => (
                  <>
                    {rowLink(row, column.cell(row, nameOf, query), `Заява ${row.regNumber}`)}
                    {annulled(row)}
                    {hint(row)}
                  </>
                ),
        };
      }),
    ];
  }, [columns, sort, onSort, search, pathname, nameOf, showNumber, query, filters]);

  return (
    <DataTable
      caption="Реєстр заяв"
      rows={rows}
      columns={tableColumns}
      getRowId={(row) => row.id}
      widths={widths}
      onWidthsChange={onWidthsChange}
      scrollClassName={styles.tableScroll}
      // Only the columns after «№» move, and those ids are RegistryColumn ids.
      onColumnMove={(id, targetId) =>
        onColumnMove(id as RegistryColumn['id'], targetId as RegistryColumn['id'])
      }
      rowProps={(row) => ({
        className: clsx(styles.row, row.status === 'ANNULLED' && styles.annulledRow),
        onClick: (event) => openRow(event, `/applications/${row.id}`),
        onAuxClick: (event) => openRow(event, `/applications/${row.id}`),
      })}
    />
  );
}
