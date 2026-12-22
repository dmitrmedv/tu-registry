import {
  canAssignEngineers,
  canRegisterApplications,
  PAGE_SIZES,
  seesAllDepartments,
} from '@tu-registry/shared';
import clsx from 'clsx';
import { useEffect } from 'react';
import { useCurrentUser } from '@/features/auth';
import {
  ActiveFilters,
  ColumnsPicker,
  RegistryFilters,
  RegistryTable,
  toApiQuery,
  useApplicationList,
  useColumnFilters,
  useRegistryColumns,
  useRegistryParams,
  useUserOptions,
} from '@/features/registry';
import styles from '@/features/registry/registry.module.scss';
import { useHeightVariable } from '@/shared/hooks/useHeightVariable';
import { Button, LinkButton, LoadFailed, Pagination, SelectField, Spinner } from '@/shared/ui';
import pageStyles from '../page.module.scss';

const PAGE_SIZE_OPTIONS = PAGE_SIZES.map((size) => ({ value: String(size), label: `по ${size}` }));

export function RegistryPage() {
  const user = useCurrentUser();
  const registers = canRegisterApplications(user.role);
  const { params, update, reset, activeFilterCount } = useRegistryParams();
  const list = useApplicationList(toApiQuery(params, user));
  // The department's column and filter: for those who see every department (2026-12-19).
  const isAdmin = seesAllDepartments(user.role);
  const users = useUserOptions();
  const columns = useRegistryColumns(user.id, isAdmin);
  const filters = useColumnFilters(params, update, isAdmin, users.data);
  const meta = list.data?.meta;
  // The table's box fits under the filters (see `.tableScroll`).
  const barRef = useHeightVariable<HTMLDivElement>('--registry-bar-height');

  // Another page starts from its first row, not where the previous one was scrolled to.
  const changePage = (patch: { page?: number; limit?: number }) => {
    update(patch);
    window.scrollTo({ top: 0 });
  };

  // A page number beyond the end (e.g. after narrowing filters) jumps to the last page.
  useEffect(() => {
    if (meta && params.page > meta.totalPages) update({ page: meta.totalPages }, { replace: true });
  }, [meta, params.page, update]);

  return (
    <section className={pageStyles.wide}>
      <div className={pageStyles.header}>
        {/* A ВТВ engineer sees the applications assigned to them (2026-12-19). */}
        {user.role === 'ENGINEER' ? (
          <h1 className={styles.ownTitle}>Мої заяви</h1>
        ) : (
          <h1 className="visually-hidden">Реєстр заяв</h1>
        )}
        {/* The head of the ВТВ's queue: those still without an engineer (2026-12-19). */}
        {canAssignEngineers(user.role) && (
          <Button
            aria-pressed={params.assignee === 'none'}
            variant={params.assignee === 'none' ? 'primary' : 'secondary'}
            onClick={() => update({ assignee: params.assignee === 'none' ? '' : 'none', page: 1 })}
          >
            Нерозподілені
          </Button>
        )}
        {/* Registrars and admins only (2026-12-19). */}
        {registers && (
          <LinkButton to="/applications/new" variant="primary">
            Нова заява
          </LinkButton>
        )}
      </div>

      {/* Filters and the result bar (count, pages, page size) stay on screen while scrolling. */}
      <div ref={barRef} className={styles.stickyBar}>
        <RegistryFilters showDepartment={isAdmin} params={params} update={update} />
        {/* The chips of what is set share the row with «Знайдено» and «Колонки» (2026-12-13):
            setting a filter does not push the table down. With nothing found, they stay. */}
        {meta && (meta.total > 0 || activeFilterCount > 0) && (
          <div className={styles.summary}>
            <div className={styles.summaryStart}>
              {meta.total > 0 && (
                <>
                  <span role="status">Знайдено: {meta.total}</span>
                  <ColumnsPicker
                    columns={columns.available}
                    isVisible={columns.isVisible}
                    onChange={columns.setVisible}
                    numberShown={columns.numberShown}
                    onNumberChange={columns.setNumberShown}
                    onMove={columns.moveColumn}
                    onReset={columns.resetColumns}
                    isDefault={columns.isDefault}
                  />
                </>
              )}
              <ActiveFilters
                params={params}
                showDepartment={isAdmin}
                update={update}
                reset={reset}
                activeFilterCount={activeFilterCount}
                users={users.data}
              />
            </div>
            {meta.total > 0 && (
              <div className={styles.paging}>
                <Pagination
                  page={meta.page}
                  totalPages={meta.totalPages}
                  onChange={(page) => changePage({ page })}
                />
                <SelectField
                  className={styles.pageSize}
                  label="Рядків на сторінці"
                  options={PAGE_SIZE_OPTIONS}
                  value={String(params.limit)}
                  onChange={(e) => changePage({ limit: Number(e.target.value) })}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {list.isPending ? (
        <Spinner label="Завантаження заяв…" />
      ) : list.isError ? (
        <LoadFailed error={list.error} onRetry={() => list.refetch()} />
      ) : meta!.total === 0 ? (
        <div className={styles.empty}>
          {params.user === 'mine' && activeFilterCount === 1 ? (
            <>
              <p>Ви ще не зареєстрували жодної заяви.</p>
              <div className={styles.emptyActions}>
                {registers && (
                  <LinkButton to="/applications/new" variant="primary">
                    Нова заява
                  </LinkButton>
                )}
                <Button onClick={() => update({ user: 'all' })}>Показати всі заяви</Button>
              </div>
            </>
          ) : activeFilterCount > 0 ? (
            <>
              <p>Нічого не знайдено за вказаними умовами.</p>
              <Button onClick={reset}>Скинути фільтри</Button>
            </>
          ) : (
            <>
              <p>Заяв ще немає.</p>
              {registers && (
                <LinkButton to="/applications/new" variant="primary">
                  Нова заява
                </LinkButton>
              )}
            </>
          )}
        </div>
      ) : (
        <>
          <div
            className={clsx(list.isPlaceholderData && styles.loadingTable)}
            aria-busy={list.isFetching}
          >
            <RegistryTable
              // A new box per page: it starts from the first row (the table scrolls in it).
              key={`${params.page}:${params.limit}`}
              columns={columns.visible}
              showNumber={columns.numberShown}
              rows={list.data.data}
              sort={params.sort}
              onSort={(sort) => update({ sort })}
              widths={columns.widths}
              onWidthsChange={columns.setWidths}
              onColumnMove={columns.moveColumn}
              query={params.q}
              filters={filters}
            />
          </div>
        </>
      )}
    </section>
  );
}
