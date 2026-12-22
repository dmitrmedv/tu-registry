import {
  AREA_TYPES,
  CONNECTION_TYPES,
  GASIFICATION_TYPES,
  OBJECT_CATEGORIES,
  OBJECT_TYPES,
  STAGE_FILTERS,
  SUBMISSION_METHODS,
  type UserOptionDto,
} from '@tu-registry/shared';
import type { ReactNode } from 'react';
import {
  AREA_TYPE_LABELS,
  CONNECTION_TYPE_LABELS,
  GASIFICATION_TYPE_LABELS,
  OBJECT_CATEGORY_LABELS,
  OBJECT_TYPE_LABELS,
  REGISTRY_STAGE_LABELS,
  SUBMISSION_METHOD_LABELS,
} from '@/shared/lib/labels';
import { ChoiceList, type Option, RangeForm } from './FilterFields';
import type { RegistryColumn } from './registryColumns';
import type { RegistryParams } from './registryParams';
import { useFilterOptions } from './useFilterOptions';

/** What a column's header filter shows: whether it is set and its fields. */
export type ColumnFilterDef = {
  active: boolean;
  render: (close: () => void) => ReactNode;
};

export type ColumnFilters = Partial<Record<RegistryColumn['id'], ColumnFilterDef>>;

type Update = (patch: Partial<RegistryParams>) => void;

const options = <T extends string>(
  values: readonly T[],
  labels: Record<T, string>,
  all: string,
) => [{ value: '', label: all }, ...values.map((value) => ({ value, label: labels[value] }))];

/**
 * The registry's filters, each in its column's header (2026-12-13, instead of the «Ще фільтри»
 * panel and the quick views). They write the same URL state; what is set is also listed in the
 * chips over the table, so a filter of a column hidden later stays in view.
 */
export function useColumnFilters(
  params: RegistryParams,
  update: Update,
  showDepartment: boolean,
  users: UserOptionDto[] | undefined,
): ColumnFilters {
  const { engineerOptions, user, userOptions } = useFilterOptions(params, showDepartment, users);

  const choice = <K extends keyof RegistryParams>(
    key: K,
    legend: string,
    list: Option[],
    value = String(params[key]),
    none = '',
  ): ColumnFilterDef => ({
    active: value !== none,
    render: (close) => (
      <ChoiceList
        legend={legend}
        options={list}
        value={value}
        onChoose={(chosen) => update({ [key]: chosen } as Partial<RegistryParams>)}
        onClose={close}
      />
    ),
  });

  const range = (
    kind: 'date' | 'flow',
    fromKey: 'from' | 'flowFrom' | 'tuFrom' | 'responseFrom',
    toKey: 'to' | 'flowTo' | 'tuTo' | 'responseTo',
  ): ColumnFilterDef => ({
    active: !!(params[fromKey] || params[toKey]),
    render: (close) => (
      <RangeForm
        kind={kind}
        from={params[fromKey]}
        to={params[toKey]}
        onApply={(from, to) => {
          update({ [fromKey]: from, [toKey]: to });
          close();
        }}
      />
    ),
  });

  return {
    objectType: choice(
      'type',
      'Тип обʼєкта',
      options(OBJECT_TYPES, OBJECT_TYPE_LABELS, 'Усі типи'),
    ),
    objectCategory: choice(
      'category',
      'Категорія',
      options(OBJECT_CATEGORIES, OBJECT_CATEGORY_LABELS, 'Усі категорії'),
    ),
    areaType: choice('area', 'Місцевість', options(AREA_TYPES, AREA_TYPE_LABELS, 'Усі')),
    submissionMethod: choice(
      'submission',
      'Спосіб надання',
      options(SUBMISSION_METHODS, SUBMISSION_METHOD_LABELS, 'Усі'),
    ),
    gasificationType: choice(
      'gas',
      'Вид газифікації',
      options(GASIFICATION_TYPES, GASIFICATION_TYPE_LABELS, 'Усі'),
    ),
    stage: choice('stage', 'Стан', options(STAGE_FILTERS, REGISTRY_STAGE_LABELS, 'Усі')),
    engineer: choice('engineer', 'Інженер', engineerOptions),
    assignee: choice('assignee', 'Виконавець', [
      { value: '', label: 'Усі' },
      { value: 'none', label: 'Не призначено' },
      ...engineerOptions.slice(1),
    ]),
    createdBy: choice('user', 'Зареєстрував', userOptions, user, 'all'),
    connectionType: choice(
      'connection',
      'Тип приєднання',
      options(CONNECTION_TYPES, CONNECTION_TYPE_LABELS, 'Усі'),
    ),
    gasFlow: range('flow', 'flowFrom', 'flowTo'),
    // The same period as «Період» over the table (2026-12-13).
    regDate: range('date', 'from', 'to'),
    tuDate: range('date', 'tuFrom', 'tuTo'),
    lastResponseDate: range('date', 'responseFrom', 'responseTo'),
  };
}
