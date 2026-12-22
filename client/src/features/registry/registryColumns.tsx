import type { ApplicationListItemDto, SortField } from '@tu-registry/shared';
import type { ReactNode } from 'react';
import { formatCalendarDate, formatGasFlow, shortName } from '@/shared/lib/format';
import { Highlight, ShortText } from '@/shared/ui';
import {
  AREA_TYPE_LABELS,
  GASIFICATION_TYPE_LABELS,
  CONNECTION_TYPE_LABELS,
  formatObjectCategory,
  OBJECT_TYPE_LABELS,
  REGISTRY_STAGE_LABELS,
  SUBMISSION_METHOD_LABELS,
} from '@/shared/lib/labels';

type Row = ApplicationListItemDto;

/** A registry column after «№» (which is always shown: it is the row's link). */
export type RegistryColumn = {
  id: Exclude<SortField, 'regNumber'>;
  label: string;
  /**
   * The full name where the header is short (2026-12-13: «Q, м³/год»): a tip on the header,
   * and the name in «Колонки» and in the filter's.
   */
  title?: string;
  /** `query`: the search box's text, marked where the server searches it (2026-12-12). */
  cell: (row: Row, nameOfDepartment: (id: string) => string, query: string) => ReactNode;
  /**
   * The text the server's search box looks in (2026-12-12): the found piece is marked; a row
   * found only in a hidden column says so under its number.
   */
  searched?: (row: Row) => string | null;
  /** Long text wraps; short values stay on one line (cut with «…» when narrowed). */
  wrap?: boolean;
  /** Dates, document numbers and the gas flow centred (2026-12-13); the rest to the left. */
  align?: 'center';
  /** The default width, px; the viewer can change it (see useRegistryColumns). */
  size: number;
  /**
   * The narrowest the viewer can make it, px (2026-12-13), per column: a date or a number stays
   * whole; a header keeps its longest word whole — with a filter that is the word plus about
   * 70 px for the paddings, the sort mark and the funnel (measured at 14 px in Chromium).
   */
  minSize: number;
  /** Shown until the viewer changes it in «Колонки». */
  visibleByDefault: boolean;
  /** Admins only: users always see one department. */
  adminOnly?: boolean;
};

const date = (value: string | null) => (value ? formatCalendarDate(value) : '—');

/** «7 900,5»: thousands apart (a no-break space), as the documents write the flow otherwise. */
const groupedFlow = (value: number) => {
  const [whole, fraction] = formatGasFlow(value, false).split(',');
  return `${Number(whole).toLocaleString('uk-UA')},${fraction}`;
};

/** A searched text field: the found piece marked, «—» when empty. */
const found = (value: string | null, query: string) =>
  value ? <Highlight text={value} query={query} /> : '—';

export const REGISTRY_COLUMNS: RegistryColumn[] = [
  {
    id: 'regDate',
    label: 'Дата реєстрації',
    size: 140,
    minSize: 140,
    cell: (row) => formatCalendarDate(row.regDate),
    align: 'center',
    visibleByDefault: true,
  },
  {
    id: 'department',
    label: 'Управління',
    size: 160,
    minSize: 110,
    cell: (row, nameOf) => nameOf(row.department),
    visibleByDefault: true,
    adminOnly: true,
  },
  {
    id: 'customer',
    label: 'Замовник',
    size: 240,
    minSize: 140,
    searched: (row) => row.customer,
    cell: (row, _, query) => <Highlight text={row.customer} query={query} />,
    wrap: true,
    visibleByDefault: true,
  },
  {
    id: 'areaType',
    label: 'Місцевість',
    size: 150,
    minSize: 145,
    cell: (row) => (row.areaType ? AREA_TYPE_LABELS[row.areaType] : '—'),
    visibleByDefault: false,
  },
  {
    id: 'submissionMethod',
    label: 'Спосіб надання',
    size: 170,
    minSize: 160,
    cell: (row) => (row.submissionMethod ? SUBMISSION_METHOD_LABELS[row.submissionMethod] : '—'),
    visibleByDefault: false,
  },
  {
    id: 'objectAddress',
    label: 'Адреса',
    size: 370,
    minSize: 160,
    // A long address (2026-12-05: past 500 characters) shortened with «…», all of it on hover.
    searched: (row) => row.objectAddress,
    cell: (row, _, query) => <ShortText text={row.objectAddress} query={query} />,
    wrap: true,
    visibleByDefault: true,
  },
  {
    id: 'objectType',
    label: 'Тип обʼєкта',
    size: 130,
    minSize: 120,
    cell: (row) => OBJECT_TYPE_LABELS[row.objectType],
    visibleByDefault: true,
  },
  {
    id: 'objectCategory',
    label: 'Категорія',
    size: 200,
    minSize: 135,
    cell: (row) => formatObjectCategory(row.objectCategory, row.objectCategoryOther),
    wrap: true,
    visibleByDefault: false,
  },
  {
    id: 'stage',
    label: 'Стан',
    size: 170,
    minSize: 120,
    // Annulled, the ВТВ's status before the TU, else the stage: as the server says (2026-12-20).
    cell: (row) => REGISTRY_STAGE_LABELS[row.stage],
    visibleByDefault: true,
  },
  {
    id: 'lastResponseDate',
    label: 'Дата відповіді',
    size: 130,
    minSize: 130,
    cell: (row) => date(row.lastResponseDate),
    align: 'center',
    visibleByDefault: true,
  },
  {
    id: 'lastResponseNumber',
    label: 'Номер відповіді',
    size: 150,
    minSize: 95,
    searched: (row) => row.lastResponseNumber,
    cell: (row, _, query) => found(row.lastResponseNumber, query),
    align: 'center',
    visibleByDefault: false,
  },
  {
    id: 'tuDate',
    label: 'Дата ТУ',
    size: 110,
    minSize: 110,
    cell: (row) => date(row.tuDate),
    align: 'center',
    visibleByDefault: true,
  },
  {
    id: 'tuNumber',
    label: 'Номер ТУ',
    size: 120,
    minSize: 90,
    searched: (row) => row.tuNumber,
    cell: (row, _, query) => found(row.tuNumber, query),
    align: 'center',
    visibleByDefault: true,
  },
  {
    // The last contract not cancelled (2026-11-22).
    id: 'contractNumber',
    label: 'Номер договору',
    size: 140,
    minSize: 100,
    searched: (row) => row.contractNumber,
    cell: (row, _, query) => found(row.contractNumber, query),
    align: 'center',
    visibleByDefault: false,
  },
  {
    id: 'gasFlow',
    // Short: the values are short (2026-12-13); Q — the gas flow, as engineers write it.
    label: 'Q, м³/год',
    title: 'Потужність (Q), м³/год',
    size: 120,
    minSize: 115,
    cell: (row) => (row.gasFlow === null ? '—' : groupedFlow(row.gasFlow)),
    align: 'center',
    visibleByDefault: false,
  },
  {
    id: 'connectionType',
    label: 'Тип приєднання',
    size: 200,
    minSize: 150,
    cell: (row) => (row.connectionType ? CONNECTION_TYPE_LABELS[row.connectionType] : '—'),
    wrap: true,
    visibleByDefault: false,
  },
  {
    id: 'engineer',
    label: 'Інженер',
    size: 160,
    minSize: 125,
    cell: (row) => row.engineerName ?? '—',
    visibleByDefault: true,
  },
  {
    // Who prepares the TU and the response (2026-12-19), chosen by the head of the ВТВ.
    id: 'assignee',
    label: 'Виконавець',
    size: 170,
    minSize: 145,
    cell: (row) => row.assigneeName ?? '—',
    visibleByDefault: true,
  },
  {
    id: 'gasificationType',
    label: 'Вид газифікації',
    size: 160,
    minSize: 145,
    cell: (row) => (row.gasificationType ? GASIFICATION_TYPE_LABELS[row.gasificationType] : '—'),
    visibleByDefault: false,
  },
  {
    id: 'accountNumber',
    label: 'Особовий рахунок / № договору',
    size: 180,
    minSize: 110,
    searched: (row) => row.accountNumber,
    cell: (row, _, query) => found(row.accountNumber, query),
    visibleByDefault: false,
  },
  {
    id: 'customerRepresentative',
    label: 'Представник замовника',
    size: 220,
    minSize: 130,
    searched: (row) => row.customerRepresentative,
    cell: (row, _, query) => found(row.customerRepresentative, query),
    wrap: true,
    visibleByDefault: false,
  },
  {
    id: 'createdBy',
    label: 'Зареєстрував',
    size: 180,
    minSize: 165,
    cell: (row) => shortName(row.createdBy.fullName),
    visibleByDefault: false,
  },
];
