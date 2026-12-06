import type { ApplicationDto, TieInDto, TieInFileKind } from '@tu-registry/shared';
import { useState } from 'react';
import { canDeleteDocument, canManageDocuments, canRestoreDocument } from '@/features/applications';
import { useCurrentUser } from '@/features/auth';
import {
  CancelDocumentDialog,
  DocumentFrame,
  DocumentNotes,
  documentStyles as styles,
} from '@/features/documents';
import { toApiError } from '@/shared/api/apiError';
import { formatCalendarDate, formatDateTime } from '@/shared/lib/format';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { openPdf } from '@/shared/lib/pdf';
import {
  Badge,
  CardFooter,
  ConfirmDialog,
  DataList,
  DataRow,
  IconButton,
  LoadFailed,
  Spinner,
} from '@/shared/ui';
import { tieInsApi } from './api';
import { useCancelTieIn, useDeleteTieIn, useRestoreTieIn, useTieIns } from './queries';
import { TieInDialog } from './TieInDialog';
import { tieInName } from './tieInName';

type DialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; tieIn: TieInDto }
  | { kind: 'cancel'; tieIn: TieInDto }
  | { kind: 'delete'; tieIn: TieInDto };

const FILE_LABELS: Record<TieInFileKind, string> = {
  scheme: 'Переглянути скан схеми',
  formN: 'Переглянути скан форми Н',
  act: 'Переглянути скан акта надання послуги з приєднання',
};

/**
 * The «Врізка» tab of the card (2026-12-06): the valid tie-in first, cancelled ones paged with
 * ‹ ›. ＋ adds a new one only while there is no valid one (the server enforces it too).
 */
export function TieInTab({ app }: { app: ApplicationDto }) {
  const user = useCurrentUser();
  const list = useTieIns(app.id);
  const cancel = useCancelTieIn(app.id);
  const restore = useRestoreTieIn(app.id);
  const remove = useDeleteTieIn(app.id);
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });
  const [shownId, setShownId] = useState<string | null>(null);
  const close = () => setDialog({ kind: 'none' });
  const manage = canManageDocuments(app, user);

  const run = async (action: () => Promise<unknown>, done?: string) => {
    try {
      await action();
      if (done) notifySuccess(done);
    } catch (e) {
      notifyError(toApiError(e).message);
    }
  };
  const openFile = (tieIn: TieInDto, kind: TieInFileKind) =>
    run(() => openPdf(() => tieInsApi.file(app.id, tieIn.id, kind), tieIn[kind]?.name ?? ''));

  if (list.isPending) return <Spinner label="Завантаження врізки…" />;
  if (list.isError) return <LoadFailed error={list.error} onRetry={() => list.refetch()} />;

  const tieIns = list.data;
  const valid = tieIns.find((row) => !row.cancellation);
  const shown = tieIns.find((row) => row.id === shownId) ?? valid ?? tieIns.at(-1);
  const position = shown ? tieIns.indexOf(shown) : -1;
  const addButton = manage && !valid && (
    <IconButton icon="plus" label="Додати врізку" onClick={() => setDialog({ kind: 'create' })} />
  );

  return (
    <>
      {shown ? (
        <DocumentFrame
          title="Врізка"
          label={`${tieInName(shown)} від ${formatCalendarDate(shown.enteredDate)}`}
          cancelled={Boolean(shown.cancellation)}
          footer={
            <>
              <div className={styles.frameScans}>
                {(['scheme', 'formN', 'act'] as const).map(
                  (kind) =>
                    shown[kind] && (
                      <IconButton
                        key={kind}
                        icon="eye"
                        label={FILE_LABELS[kind]}
                        title={shown[kind].name}
                        onClick={() => openFile(shown, kind)}
                      />
                    ),
                )}
              </div>
              <div className={styles.frameFooterEnd}>
                {tieIns.length > 1 && (
                  <div className={styles.frameActions}>
                    <IconButton
                      icon="chevronLeft"
                      label="Попередня врізка"
                      disabled={position === 0}
                      onClick={() => setShownId(tieIns[position - 1]!.id)}
                    />
                    <IconButton
                      icon="chevronRight"
                      label="Наступна врізка"
                      disabled={position === tieIns.length - 1}
                      onClick={() => setShownId(tieIns[position + 1]!.id)}
                    />
                  </div>
                )}
                <div className={styles.frameActions}>
                  {addButton}
                  {manage && !shown.cancellation && (
                    <>
                      <IconButton
                        icon="pencil"
                        label="Редагувати"
                        onClick={() => setDialog({ kind: 'edit', tieIn: shown })}
                      />
                      <IconButton
                        icon="ban"
                        label="Скасувати"
                        tone="danger"
                        onClick={() => setDialog({ kind: 'cancel', tieIn: shown })}
                      />
                    </>
                  )}
                  {shown.cancellation && canRestoreDocument(app, user) && (
                    <IconButton
                      icon="restore"
                      label="Відновити"
                      loading={restore.isPending}
                      onClick={() =>
                        run(
                          () => restore.mutateAsync({ id: shown.id, version: shown.version }),
                          `${tieInName(shown)} відновлено`,
                        )
                      }
                    />
                  )}
                  {canDeleteDocument(app, user) && (
                    <IconButton
                      icon="trash"
                      label="Видалити"
                      tone="danger"
                      onClick={() => setDialog({ kind: 'delete', tieIn: shown })}
                    />
                  )}
                </div>
              </div>
            </>
          }
        >
          {shown.cancellation && (
            <span className={styles.frameBadge}>
              <Badge tone="danger">Скасовано</Badge>
            </span>
          )}
          <DataList labels="fixed">
            <DataRow label="Виконує врізання">
              {shown.organization
                ? `${shown.organization.shortName} — ${shown.organization.name}`
                : 'Без врізання'}
            </DataRow>
            <DataRow label="Дата внесення">{formatCalendarDate(shown.enteredDate)}</DataRow>
            {shown.organization && (
              <DataRow label="Дата фактичного врізання">
                {shown.tieInDate ? formatCalendarDate(shown.tieInDate) : 'Ще не виконано'}
              </DataRow>
            )}
            <DataRow label="Внесено">{formatDateTime(shown.createdAt)}</DataRow>
          </DataList>
          <DocumentNotes
            cancellation={shown.cancellation}
            previousScans={[]}
            onOpenScan={() => {}}
          />
        </DocumentFrame>
      ) : (
        <>
          <p className={styles.muted}>Врізку ще не внесено.</p>
          <CardFooter actions={addButton} />
        </>
      )}

      {(dialog.kind === 'create' || dialog.kind === 'edit') && (
        <TieInDialog
          app={app}
          tieIn={dialog.kind === 'edit' ? dialog.tieIn : undefined}
          onClose={close}
          onSaved={(saved) => {
            notifySuccess(`${tieInName(saved)} ${dialog.kind === 'edit' ? 'збережено' : 'додано'}`);
            close();
          }}
        />
      )}
      {dialog.kind === 'delete' && (
        <ConfirmDialog
          open
          danger
          title={`Видалити ${tieInName(dialog.tieIn, 'врізку')}?`}
          confirmLabel="Видалити"
          loading={remove.isPending}
          onCancel={close}
          onConfirm={async () => {
            const { tieIn } = dialog;
            try {
              await remove.mutateAsync({ id: tieIn.id, version: tieIn.version });
              close();
              notifySuccess(`${tieInName(tieIn)} видалено`);
            } catch (e) {
              notifyError(toApiError(e).message);
            }
          }}
        >
          <p>Врізку буде видалено назавжди разом зі сканами. Цю дію не можна скасувати.</p>
        </ConfirmDialog>
      )}
      {dialog.kind === 'cancel' && (
        <CancelDocumentDialog
          title={`Скасувати ${tieInName(dialog.tieIn, 'врізку')}?`}
          onClose={close}
          onConfirm={(reason) =>
            cancel.mutateAsync({
              id: dialog.tieIn.id,
              input: { reason, version: dialog.tieIn.version },
            })
          }
        />
      )}
    </>
  );
}
