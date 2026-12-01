import type { SubcontractorDto } from '@tu-registry/shared';
import { useState } from 'react';
import {
  SubcontractorDialog,
  SubcontractorsTable,
  useSubcontractors,
  useUpdateSubcontractor,
} from '@/features/subcontractors';
import { toApiError } from '@/shared/api/apiError';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { Button, ConfirmDialog, LoadFailed, Spinner } from '@/shared/ui';
import pageStyles from '../page.module.scss';

type DialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; subcontractor: SubcontractorDto }
  | { kind: 'deactivate'; subcontractor: SubcontractorDto };

/** The register of subcontractors (2026-12-01): an admin's only. */
export function SubcontractorsPage() {
  const list = useSubcontractors();
  const update = useUpdateSubcontractor();
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });
  const close = () => setDialog({ kind: 'none' });

  const setActive = async (row: SubcontractorDto, isActive: boolean) => {
    try {
      await update.mutateAsync({ id: row.id, input: { isActive } });
      notifySuccess(
        isActive
          ? `Субпідрядника «${row.name}» активовано`
          : `Субпідрядника «${row.name}» деактивовано`,
      );
      close();
    } catch (e) {
      notifyError(toApiError(e).message);
    }
  };

  return (
    <section className={pageStyles.wide}>
      <div className={pageStyles.header}>
        <h1>Субпідрядники</h1>
        <Button variant="primary" onClick={() => setDialog({ kind: 'create' })}>
          Додати субпідрядника
        </Button>
      </div>
      <p className={pageStyles.muted}>
        Субпідрядника обирають у договорі субпідряду; його реквізити потрапляють у документ Word.
        Договір зберігає реквізити на момент внесення: зміни тут не змінюють уже внесених договорів.
        Субпідрядник не видаляється, а деактивується.
      </p>

      {list.isPending ? (
        <Spinner label="Завантаження субпідрядників…" />
      ) : list.isError ? (
        <LoadFailed error={list.error} onRetry={() => list.refetch()} />
      ) : list.data.length === 0 ? (
        <p className={pageStyles.muted}>Субпідрядників ще не додано.</p>
      ) : (
        <SubcontractorsTable
          subcontractors={list.data}
          onEdit={(subcontractor) => setDialog({ kind: 'edit', subcontractor })}
          onDeactivate={(subcontractor) => setDialog({ kind: 'deactivate', subcontractor })}
          onActivate={(row) => setActive(row, true)}
        />
      )}

      {(dialog.kind === 'create' || dialog.kind === 'edit') && (
        <SubcontractorDialog
          subcontractor={dialog.kind === 'edit' ? dialog.subcontractor : undefined}
          onClose={close}
          onSaved={(saved) => {
            notifySuccess(
              dialog.kind === 'edit'
                ? `Субпідрядника «${saved.name}» збережено`
                : `Субпідрядника «${saved.name}» додано`,
            );
            close();
          }}
        />
      )}

      {dialog.kind === 'deactivate' && (
        <ConfirmDialog
          open
          title={`Деактивувати субпідрядника «${dialog.subcontractor.name}»?`}
          confirmLabel="Деактивувати"
          loading={update.isPending}
          onCancel={close}
          onConfirm={() => setActive(dialog.subcontractor, false)}
        >
          <p>Внесені договори не зміняться. У нових договорах обрати його не можна.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
