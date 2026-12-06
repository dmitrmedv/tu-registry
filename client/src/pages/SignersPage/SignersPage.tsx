import type { Department, SignerDto } from '@tu-registry/shared';
import { useState } from 'react';
import { useCurrentUser } from '@/features/auth';
import { useDepartments } from '@/features/departments';
import { SignerDialog, SignersTable, useSigners, useUpdateSigner } from '@/features/signers';
import { toApiError } from '@/shared/api/apiError';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { Button, ConfirmDialog, LoadFailed, SelectField, Spinner } from '@/shared/ui';
import pageStyles from '../page.module.scss';

type DialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; signer: SignerDto }
  | { kind: 'deactivate'; signer: SignerDto };

/**
 * The general contractor's signers (2026-12-01): an admin's of every department, a responsible
 * user's (`canManageSigners`) of their own.
 */
export function SignersPage() {
  const user = useCurrentUser();
  const isAdmin = user.role === 'ADMIN';
  const departments = useDepartments();
  const [department, setDepartment] = useState<Department | ''>('');
  const list = useSigners(isAdmin && department ? { department } : {});
  const update = useUpdateSigner();
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });
  const close = () => setDialog({ kind: 'none' });

  const setActive = async (row: SignerDto, isActive: boolean) => {
    try {
      await update.mutateAsync({ id: row.id, input: { isActive } });
      notifySuccess(
        isActive ? `Підписанта «${row.name}» активовано` : `Підписанта «${row.name}» деактивовано`,
      );
      close();
    } catch (e) {
      notifyError(toApiError(e).message);
    }
  };

  return (
    <section className={pageStyles.wide}>
      <div className={pageStyles.header}>
        <h1>Підписанти Генпідрядника</h1>
        <Button variant="primary" onClick={() => setDialog({ kind: 'create' })}>
          Додати підписанта
        </Button>
      </div>
      <p className={pageStyles.muted}>
        {isAdmin ? 'У кожного управління свої підписанти. ' : ''}
        Підписант за замовчуванням підставляється в кожну нову додаткову угоду чи договір субпідряду
        управління; в документі можна обрати іншого з реєстру. Документ зберігає підписанта на
        момент внесення: зміни тут не змінюють уже внесених документів. Підписант не видаляється, а
        деактивується.
      </p>
      {isAdmin && (
        <SelectField
          label="Управління"
          options={[{ value: '', label: 'Усі управління' }, ...departments.optionsWith()]}
          value={department}
          onChange={(event) => setDepartment(event.target.value as Department | '')}
        />
      )}

      {list.isPending ? (
        <Spinner label="Завантаження підписантів…" />
      ) : list.isError ? (
        <LoadFailed error={list.error} onRetry={() => list.refetch()} />
      ) : list.data.length === 0 ? (
        <p className={pageStyles.muted}>Підписантів ще не додано.</p>
      ) : (
        <SignersTable
          signers={list.data}
          departmentName={isAdmin ? departments.nameOf : undefined}
          onEdit={(signer) => setDialog({ kind: 'edit', signer })}
          onDeactivate={(signer) => setDialog({ kind: 'deactivate', signer })}
          onActivate={(row) => setActive(row, true)}
        />
      )}

      {(dialog.kind === 'create' || dialog.kind === 'edit') && (
        <SignerDialog
          signer={dialog.kind === 'edit' ? dialog.signer : undefined}
          department={department || undefined}
          onClose={close}
          onSaved={(saved) => {
            notifySuccess(
              dialog.kind === 'edit'
                ? `Підписанта «${saved.name}» збережено`
                : `Підписанта «${saved.name}» додано`,
            );
            close();
          }}
        />
      )}

      {dialog.kind === 'deactivate' && (
        <ConfirmDialog
          open
          title={`Деактивувати підписанта «${dialog.signer.name}»?`}
          confirmLabel="Деактивувати"
          loading={update.isPending}
          onCancel={close}
          onConfirm={() => setActive(dialog.signer, false)}
        >
          <p>
            Внесені документи не зміняться. У нових документах його не буде серед підписантів, а за
            замовчуванням він більше не підставляється.
          </p>
        </ConfirmDialog>
      )}
    </section>
  );
}
