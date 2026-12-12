import { type DesignOrganizationDto, kyivCalendarDate } from '@tu-registry/shared';
import { useState } from 'react';
import {
  DesignOrganizationDialog,
  DesignOrganizationsTable,
  useDesignOrganizations,
} from '@/features/designOrganizations';
import { notifySuccess } from '@/shared/lib/notify';
import { Button, LoadFailed, Spinner } from '@/shared/ui';
import pageStyles from '../page.module.scss';

type DialogState =
  { kind: 'none' } | { kind: 'create' } | { kind: 'edit'; organization: DesignOrganizationDto };

/** The register of design organizations (2026-12-12): an admin's only. */
export function DesignOrganizationsPage() {
  const list = useDesignOrganizations();
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });
  const close = () => setDialog({ kind: 'none' });

  return (
    <section className={pageStyles.wide}>
      <div className={pageStyles.header}>
        <h1>Проєктні організації</h1>
        <Button variant="primary" onClick={() => setDialog({ kind: 'create' })}>
          Додати проєктну організацію
        </Button>
      </div>
      <p className={pageStyles.muted}>
        Проєктну організацію обирають у проєкті. Організацію, ліцензія якої закінчилась, обрати не
        можна; внесені проєкти зберігають назву, з якою їх внесено.
      </p>

      {list.isPending ? (
        <Spinner label="Завантаження проєктних організацій…" />
      ) : list.isError ? (
        <LoadFailed error={list.error} onRetry={() => list.refetch()} />
      ) : list.data.length === 0 ? (
        <p className={pageStyles.muted}>Проєктних організацій ще не додано.</p>
      ) : (
        <DesignOrganizationsTable
          organizations={list.data}
          today={kyivCalendarDate()}
          onEdit={(organization) => setDialog({ kind: 'edit', organization })}
        />
      )}

      {dialog.kind !== 'none' && (
        <DesignOrganizationDialog
          organization={dialog.kind === 'edit' ? dialog.organization : undefined}
          onClose={close}
          onSaved={(saved) => {
            notifySuccess(
              dialog.kind === 'edit'
                ? `Проєктну організацію «${saved.name}» збережено`
                : `Проєктну організацію «${saved.name}» додано`,
            );
            close();
          }}
        />
      )}
    </section>
  );
}
