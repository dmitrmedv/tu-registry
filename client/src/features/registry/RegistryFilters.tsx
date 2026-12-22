import type { Department } from '@tu-registry/shared';
import { useDepartments } from '@/features/departments';
import { SelectField } from '@/shared/ui';
import { PeriodField } from './PeriodField';
import styles from './registry.module.scss';
import { isPeriodValid, type RegistryParams } from './registryParams';
import { SearchField } from './SearchField';

type Props = {
  params: RegistryParams;
  /** Admins choose the department; users always work in their own. */
  showDepartment: boolean;
  update: (patch: Partial<RegistryParams>, options?: { replace?: boolean }) => void;
};

/**
 * Over the table: the search box, the department (admins) and the registration period. The
 * other filters are in the columns' headers (2026-12-13); what is set is listed by
 * ActiveFilters in the result bar.
 */
export function RegistryFilters({ params, showDepartment, update }: Props) {
  const departments = useDepartments();

  return (
    <section className={styles.filters} aria-label="Фільтри">
      <div className={styles.mainFilters}>
        <SearchField
          className={styles.search}
          label="Пошук"
          placeholder="Номер заяви, ТУ, відповіді чи договору, замовник, адреса, представник"
          value={params.q}
          onCommit={(q) => update({ q }, { replace: true })}
        />
        {showDepartment && (
          <SelectField
            label="Управління"
            options={[{ value: 'all', label: 'Усі управління' }, ...departments.allOptions]}
            value={params.department}
            onChange={(e) => update({ department: e.target.value as Department | 'all' })}
          />
        )}
        <PeriodField
          from={params.from}
          to={params.to}
          error={isPeriodValid(params) ? undefined : 'Кінець періоду раніше за початок'}
          onChange={(period) => update(period)}
        />
      </div>
    </section>
  );
}
