import type { InstallationOrganizationDto, SupervisorDto } from '@tu-registry/shared';
import { useState } from 'react';
import {
  OrganizationDialog,
  SupervisorDialog,
  SupervisorsTable,
  useInstallationOrganizations,
  useSupervisors,
  useUpdateOrganization,
  useUpdateSupervisor,
} from '@/features/supervisors';
import { toApiError } from '@/shared/api/apiError';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { Badge, Button, ConfirmDialog, IconButton, LoadFailed, Spinner } from '@/shared/ui';
import pageStyles from '../page.module.scss';
import styles from './SupervisorsPage.module.scss';

type DialogState =
  | { kind: 'none' }
  | { kind: 'createOrganization' }
  | { kind: 'editOrganization'; organization: InstallationOrganizationDto }
  | { kind: 'deactivateOrganization'; organization: InstallationOrganizationDto }
  | { kind: 'create'; organization: InstallationOrganizationDto }
  | { kind: 'edit'; organization: InstallationOrganizationDto; supervisor: SupervisorDto }
  | { kind: 'deactivate'; supervisor: SupervisorDto };

/** «СВП — Служба врізок та підключень». */
const titleOf = (organization: InstallationOrganizationDto) =>
  `${organization.shortName} — ${organization.name}`;

/**
 * «Відповідальні за монтаж» (2026-12-02): the installation organizations and the people of each,
 * an admin's only. An organization first, then its people: «СВП — Людковський В.О.».
 */
export function SupervisorsPage() {
  const organizations = useInstallationOrganizations();
  const people = useSupervisors();
  const updateOrganization = useUpdateOrganization();
  const update = useUpdateSupervisor();
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });
  const close = () => setDialog({ kind: 'none' });

  const run = async (action: () => Promise<unknown>, done: string) => {
    try {
      await action();
      notifySuccess(done);
      close();
    } catch (e) {
      notifyError(toApiError(e).message);
    }
  };
  const setActive = (row: SupervisorDto, isActive: boolean) =>
    run(
      () => update.mutateAsync({ id: row.id, input: { isActive } }),
      isActive ? `${row.fullName}: активовано` : `${row.fullName}: деактивовано`,
    );
  const setOrganizationActive = (row: InstallationOrganizationDto, isActive: boolean) =>
    run(
      () => updateOrganization.mutateAsync({ id: row.id, input: { isActive } }),
      isActive ? `${row.shortName}: активовано` : `${row.shortName}: деактивовано`,
    );

  const failed = organizations.isError ? organizations : people.isError ? people : null;

  return (
    <section className={pageStyles.wide}>
      <div className={pageStyles.header}>
        <h1>Відповідальні за монтаж</h1>
        <Button variant="primary" onClick={() => setDialog({ kind: 'createOrganization' })}>
          Додати монтажну організацію
        </Button>
      </div>
      <p className={pageStyles.muted}>
        Монтажну організацію й відповідальну особу обирають у модулі «Монтаж». Монтаж зберігає назви
        й ПІБ на момент внесення: зміни тут не змінюють уже внесених. Організації й особи не
        видаляються, а деактивуються.
      </p>

      {failed ? (
        <LoadFailed error={failed.error} onRetry={() => failed.refetch()} />
      ) : !organizations.data || !people.data ? (
        <Spinner label="Завантаження відповідальних осіб…" />
      ) : organizations.data.length === 0 ? (
        <p className={pageStyles.muted}>Монтажних організацій ще не додано.</p>
      ) : (
        organizations.data.map((organization) => {
          const own = people.data!.filter((row) => row.organizationId === organization.id);
          return (
            <section
              key={organization.id}
              aria-label={titleOf(organization)}
              className={`${styles.organization} ${organization.isActive ? '' : styles.inactive}`}
            >
              <div className={styles.organizationHeader}>
                <h2>{titleOf(organization)}</h2>
                {!organization.isActive && <Badge>Неактивна</Badge>}
                <IconButton
                  icon="pencil"
                  label={`Редагувати: ${organization.shortName}`}
                  onClick={() => setDialog({ kind: 'editOrganization', organization })}
                />
                {organization.isActive ? (
                  <>
                    <IconButton
                      icon="ban"
                      tone="danger"
                      label={`Деактивувати: ${organization.shortName}`}
                      onClick={() => setDialog({ kind: 'deactivateOrganization', organization })}
                    />
                    <Button onClick={() => setDialog({ kind: 'create', organization })}>
                      Додати відповідальну особу
                    </Button>
                  </>
                ) : (
                  <IconButton
                    icon="check"
                    label={`Активувати: ${organization.shortName}`}
                    onClick={() => setOrganizationActive(organization, true)}
                  />
                )}
              </div>
              {own.length === 0 ? (
                <p className={styles.empty}>Відповідальних осіб ще не додано.</p>
              ) : (
                <SupervisorsTable
                  caption={`Відповідальні особи: ${organization.shortName}`}
                  supervisors={own}
                  onEdit={(supervisor) => setDialog({ kind: 'edit', organization, supervisor })}
                  onDeactivate={(supervisor) => setDialog({ kind: 'deactivate', supervisor })}
                  onActivate={(row) => setActive(row, true)}
                />
              )}
            </section>
          );
        })
      )}

      {(dialog.kind === 'createOrganization' || dialog.kind === 'editOrganization') && (
        <OrganizationDialog
          organization={dialog.kind === 'editOrganization' ? dialog.organization : undefined}
          onClose={close}
          onSaved={(saved) => {
            notifySuccess(
              dialog.kind === 'editOrganization'
                ? `${saved.shortName}: збережено`
                : `${saved.shortName}: додано`,
            );
            close();
          }}
        />
      )}

      {(dialog.kind === 'create' || dialog.kind === 'edit') && (
        <SupervisorDialog
          organization={dialog.organization}
          supervisor={dialog.kind === 'edit' ? dialog.supervisor : undefined}
          onClose={close}
          onSaved={(saved) => {
            notifySuccess(
              dialog.kind === 'edit' ? `${saved.fullName}: збережено` : `${saved.fullName}: додано`,
            );
            close();
          }}
        />
      )}

      {dialog.kind === 'deactivateOrganization' && (
        <ConfirmDialog
          open
          title={`Деактивувати «${dialog.organization.shortName}»?`}
          confirmLabel="Деактивувати"
          loading={updateOrganization.isPending}
          onCancel={close}
          onConfirm={() => setOrganizationActive(dialog.organization, false)}
        >
          <p>Внесені монтажі не зміняться. У нових обрати цю організацію не можна.</p>
        </ConfirmDialog>
      )}

      {dialog.kind === 'deactivate' && (
        <ConfirmDialog
          open
          title={`Деактивувати «${dialog.supervisor.fullName}»?`}
          confirmLabel="Деактивувати"
          loading={update.isPending}
          onCancel={close}
          onConfirm={() => setActive(dialog.supervisor, false)}
        >
          <p>Внесені монтажі не зміняться. У нових обрати цю особу не можна.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
