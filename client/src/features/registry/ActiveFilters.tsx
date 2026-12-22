import type { UserOptionDto } from '@tu-registry/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { formatCalendarDate } from '@/shared/lib/format';
import {
  AREA_TYPE_LABELS,
  CONNECTION_TYPE_LABELS,
  GASIFICATION_TYPE_LABELS,
  OBJECT_CATEGORY_LABELS,
  OBJECT_TYPE_LABELS,
  REGISTRY_STAGE_LABELS,
  SUBMISSION_METHOD_LABELS,
} from '@/shared/lib/labels';
import { Button, IconButton } from '@/shared/ui';
import styles from './registry.module.scss';
import type { RegistryParams } from './registryParams';
import { useFilterOptions } from './useFilterOptions';

type Props = {
  params: RegistryParams;
  showDepartment: boolean;
  update: (patch: Partial<RegistryParams>) => void;
  reset: () => void;
  activeFilterCount: number;
  users: UserOptionDto[] | undefined;
};

/** «з 01.03.2026 по 31.03.2026», or one end of it. */
const between = (from: string, to: string, format: (bound: string) => string) =>
  [from && `з ${format(from)}`, to && `по ${format(to)}`].filter(Boolean).join(' ');
const flow = (from: string, to: string) =>
  `${[from && `від ${from}`, to && `до ${to}`].filter(Boolean).join(' ')} м³/год`;

/**
 * What is set in the columns' headers: a button «Фільтри (N)» in the result bar's row, next to
 * «Знайдено» and «Колонки», opening the list of them, each removable (2026-12-13: chips
 * did not fit one row); «Скинути всі фільтри» stays next to it. A filter of a hidden column stays in view
 * here. Escape or a click outside closes the list.
 */
export function ActiveFilters({
  params,
  showDepartment,
  update,
  reset,
  activeFilterCount,
  users,
}: Props) {
  const { engineerName, user, userName } = useFilterOptions(params, showDepartment, users);
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // What is set in the columns' headers.
  const chips = [
    params.type && { label: `Тип: ${OBJECT_TYPE_LABELS[params.type]}`, clear: { type: '' } },
    params.category && {
      label: `Категорія: ${OBJECT_CATEGORY_LABELS[params.category]}`,
      clear: { category: '' },
    },
    params.area && { label: `Місцевість: ${AREA_TYPE_LABELS[params.area]}`, clear: { area: '' } },
    params.submission && {
      label: `Спосіб надання: ${SUBMISSION_METHOD_LABELS[params.submission]}`,
      clear: { submission: '' },
    },
    params.gas && { label: GASIFICATION_TYPE_LABELS[params.gas], clear: { gas: '' } },
    params.stage && {
      label: `Стан: ${REGISTRY_STAGE_LABELS[params.stage]}`,
      clear: { stage: '' },
    },
    params.engineer && {
      label: `Інженер: ${engineerName(params.engineer)}`,
      clear: { engineer: '' },
    },
    params.assignee && {
      label:
        params.assignee === 'none'
          ? 'Виконавця не призначено'
          : `Виконавець: ${engineerName(params.assignee)}`,
      clear: { assignee: '' },
    },
    user !== 'all' && { label: `Зареєстрував: ${userName(user)}`, clear: { user: 'all' } },
    params.connection && {
      label: `Приєднання: ${CONNECTION_TYPE_LABELS[params.connection]}`,
      clear: { connection: '' },
    },
    (params.flowFrom || params.flowTo) && {
      label: `Потужність: ${flow(params.flowFrom, params.flowTo)}`,
      clear: { flowFrom: '', flowTo: '' },
    },
    (params.tuFrom || params.tuTo) && {
      label: `Дата ТУ: ${between(params.tuFrom, params.tuTo, formatCalendarDate)}`,
      clear: { tuFrom: '', tuTo: '' },
    },
    (params.responseFrom || params.responseTo) && {
      label: `Дата відповіді: ${between(params.responseFrom, params.responseTo, formatCalendarDate)}`,
      clear: { responseFrom: '', responseTo: '' },
    },
  ].filter((chip) => !!chip) as { label: string; clear: Partial<RegistryParams> }[];

  if (chips.length === 0 && activeFilterCount === 0) return null;
  // The last one removed: nothing left to list.
  const listOpen = open && chips.length > 0;
  return (
    <div className={styles.filterSummary}>
      {chips.length > 0 && (
        <div className={styles.columnsPicker} ref={wrapperRef}>
          <Button
            ref={buttonRef}
            size="sm"
            aria-expanded={listOpen}
            aria-controls={panelId}
            onClick={() => setOpen((value) => !value)}
          >
            Фільтри ({chips.length})<span aria-hidden="true">{listOpen ? ' ▴' : ' ▾'}</span>
          </Button>
          {listOpen && (
            <div id={panelId} className={styles.columnsPanel}>
              <ul className={styles.chips} aria-label="Активні фільтри">
                {chips.map((chip) => (
                  <li key={chip.label} className={styles.chip}>
                    {chip.label}
                    <button
                      type="button"
                      className={styles.chipRemove}
                      aria-label={`Прибрати фільтр «${chip.label}»`}
                      onClick={() => update(chip.clear)}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {activeFilterCount > 0 && (
        <IconButton icon="filterOff" label="Скинути всі фільтри" onClick={reset} />
      )}
    </div>
  );
}
