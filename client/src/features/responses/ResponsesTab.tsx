import type { ApplicationDto, ResponseDto } from '@tu-registry/shared';
import { useState } from 'react';
import {
  canAddResponse,
  canDeleteDocument,
  canManageDocuments,
  canMarkDelivery,
  canRestoreDocument,
} from '@/features/applications';
import { useCurrentUser } from '@/features/auth';
import {
  CancelDocumentDialog,
  CancellationNote,
  DocumentFrame,
  documentStyles as styles,
  PagedDocument,
  PreviousScans,
  ScanButton,
} from '@/features/documents';
import { toApiError } from '@/shared/api/apiError';
import { downloadFile, openPdf } from '@/shared/lib/pdf';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import {
  Badge,
  Button,
  CardFooter,
  ConfirmDialog,
  IconButton,
  LoadFailed,
  Spinner,
} from '@/shared/ui';
import { responsesApi } from './api';
import {
  useCancelClarification,
  useCancelResponse,
  useDeleteResponse,
  useResponses,
  useRestoreResponse,
  useUpdateResponse,
} from './queries';
import { ClarificationDialog } from './ClarificationDialog';
import { DeliveryDialog } from './DeliveryDialog';
import { ResponseDialog } from './ResponseDialog';
import { hasStatus, titleOf } from './responseTitle';
import { CancelledClarifications, ResponseInfo, ResponseStatus } from './ResponseView';
import viewStyles from './ResponseView.module.scss';

type DialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; response: ResponseDto }
  | { kind: 'status'; response: ResponseDto }
  | { kind: 'clearStatus'; response: ResponseDto }
  | { kind: 'clarify'; response: ResponseDto }
  | { kind: 'cancelClarification'; response: ResponseDto }
  | { kind: 'removeClarification'; response: ResponseDto }
  | { kind: 'cancel'; response: ResponseDto }
  | { kind: 'delete'; response: ResponseDto };

/**
 * The «Відповідь» tab of the card (2026-12-11): one response at a time in two parts — the
 * response itself («Загальна інформація») and what happened after it («Статус відповіді»), each
 * with its own actions at its bottom. One valid response per application (2026-12-26): ＋ in the
 * header comes once it is cancelled. The header pages through them, cancelled ones and the
 * several of older applications (‹ 2 з 3 ›); the latest is shown first, a new one once added.
 */
export function ResponsesTab({ app }: { app: ApplicationDto }) {
  const user = useCurrentUser();
  const responses = useResponses(app.id);
  const cancel = useCancelResponse(app.id);
  const cancelClarification = useCancelClarification(app.id);
  const restore = useRestoreResponse(app.id);
  const remove = useDeleteResponse(app.id);
  const update = useUpdateResponse(app.id);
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
  const openScanOf = (response: ResponseDto, fileId?: string, name = response.scan?.name ?? '') =>
    run(() => openPdf(() => responsesApi.scanFile(app.id, response.id, fileId), name));

  if (responses.isPending) return <Spinner label="Завантаження відповідей…" />;
  if (responses.isError) {
    return <LoadFailed error={responses.error} onRetry={() => responses.refetch()} />;
  }

  const list = responses.data;
  // The response paged to; the latest until the user pages.
  const shown = list.find((response) => response.id === shownId) ?? list.at(-1);
  const position = shown ? list.indexOf(shown) : -1;
  const hasValid = list.some((response) => !response.cancellation);
  const addButton = !hasValid && canAddResponse(app, user) && (
    <IconButton
      icon="plus"
      label="Додати відповідь"
      onClick={() => setDialog({ kind: 'create' })}
    />
  );
  const clarify = manage && shown && !shown.cancellation;
  // The registrar tells the customer about the response (2026-12-27), not the engineer.
  const changeStatus = clarify && canMarkDelivery(app, user);
  const addStatus = changeStatus && !hasStatus(shown);
  const addClarification = clarify && !shown.clarification;
  const editStatus = changeStatus && hasStatus(shown);
  const editClarification = clarify && Boolean(shown.clarification);
  // What is still to come after the response: each a button until it is entered.
  const statusActions = (addStatus || addClarification) && (
    <>
      {addStatus && (
        <Button onClick={() => setDialog({ kind: 'status', response: shown })}>
          Додати статус відповіді
        </Button>
      )}
      {addClarification && (
        <Button onClick={() => setDialog({ kind: 'clarify', response: shown })}>
          Внести уточнення
        </Button>
      )}
    </>
  );

  return (
    <>
      {!shown ? (
        <>
          <p className={styles.muted}>Відповідей на заяву не надавали.</p>
          <CardFooter actions={addButton} />
        </>
      ) : (
        <PagedDocument
          title={`Відповідь ${titleOf(shown)}`}
          badge={shown.cancellation && <Badge tone="danger">Скасовано</Badge>}
          pager={{
            position,
            count: list.length,
            onMove: (index) => setShownId(list[index]!.id),
            previous: 'Попередня відповідь',
            next: 'Наступна відповідь',
          }}
          add={addButton}
          split
        >
          <DocumentFrame
            title="Загальна інформація"
            hideTitle
            label={`Відповідь ${titleOf(shown)}`}
            cancelled={Boolean(shown.cancellation)}
            footer={
              <>
                {shown.document && (
                  <IconButton
                    icon="download"
                    label="Завантажити документ"
                    title={`Завантажити: ${shown.document.name}`}
                    onClick={() =>
                      run(() =>
                        downloadFile(
                          () => responsesApi.documentFile(app.id, shown.id),
                          shown.document!.name,
                        ),
                      )
                    }
                  />
                )}
                {shown.scan && (
                  <ScanButton title={shown.scan.name} onClick={() => openScanOf(shown)} />
                )}
                {shown.cancellation && <CancellationNote cancellation={shown.cancellation} />}
                <div className={styles.frameActions}>
                  {manage && !shown.cancellation && (
                    <>
                      <IconButton
                        icon="pencil"
                        label="Редагувати"
                        onClick={() => setDialog({ kind: 'edit', response: shown })}
                      />
                      <IconButton
                        icon="ban"
                        label="Скасувати"
                        tone="danger"
                        onClick={() => setDialog({ kind: 'cancel', response: shown })}
                      />
                    </>
                  )}
                  {shown.cancellation && !hasValid && canRestoreDocument(app, user) && (
                    <IconButton
                      icon="restore"
                      label="Відновити"
                      loading={restore.isPending}
                      onClick={() =>
                        run(
                          () => restore.mutateAsync({ id: shown.id, version: shown.version }),
                          `Відповідь № ${shown.outgoingNumber} відновлено`,
                        )
                      }
                    />
                  )}
                  {canDeleteDocument(app, user) && (
                    <IconButton
                      icon="trash"
                      label="Видалити"
                      tone="danger"
                      onClick={() => setDialog({ kind: 'delete', response: shown })}
                    />
                  )}
                </div>
              </>
            }
          >
            <ResponseInfo response={shown} />
            <PreviousScans
              scans={shown.previousScans}
              onOpen={(scan) => openScanOf(shown, scan.id, scan.name)}
            />
          </DocumentFrame>
          <DocumentFrame
            title="Статус відповіді"
            hideTitle
            label={`Статус відповіді № ${shown.outgoingNumber}`}
            footer={
              (editStatus || editClarification) && (
                <div className={viewStyles.actions}>
                  {editStatus && (
                    <div className={viewStyles.actionGroup}>
                      {editClarification && (
                        <span className={viewStyles.actionCaption}>Статус</span>
                      )}
                      <IconButton
                        icon="pencil"
                        label="Змінити статус"
                        onClick={() => setDialog({ kind: 'status', response: shown })}
                      />
                      <IconButton
                        icon="trash"
                        label="Очистити статус"
                        tone="danger"
                        onClick={() => setDialog({ kind: 'clearStatus', response: shown })}
                      />
                    </div>
                  )}
                  {editClarification && (
                    <div className={viewStyles.actionGroup}>
                      {editStatus && <span className={viewStyles.actionCaption}>Уточнення</span>}
                      <IconButton
                        icon="pencil"
                        label="Змінити уточнення"
                        onClick={() => setDialog({ kind: 'clarify', response: shown })}
                      />
                      <IconButton
                        icon="ban"
                        label="Скасувати уточнення"
                        tone="danger"
                        onClick={() => setDialog({ kind: 'cancelClarification', response: shown })}
                      />
                      {canDeleteDocument(app, user) && (
                        <IconButton
                          icon="trash"
                          label="Видалити уточнення"
                          tone="danger"
                          onClick={() =>
                            setDialog({ kind: 'removeClarification', response: shown })
                          }
                        />
                      )}
                    </div>
                  )}
                </div>
              )
            }
          >
            {hasStatus(shown) || shown.clarification || shown.cancelledClarifications.length > 0 ? (
              <>
                <ResponseStatus response={shown} />
                <CancelledClarifications response={shown} />
                {statusActions && <div className={viewStyles.nextStep}>{statusActions}</div>}
              </>
            ) : (
              <div className={styles.frameEmpty}>
                {statusActions || <p className={styles.muted}>Дані про передачу не внесено.</p>}
              </div>
            )}
          </DocumentFrame>
        </PagedDocument>
      )}

      {(dialog.kind === 'create' || dialog.kind === 'edit') && (
        <ResponseDialog
          app={app}
          response={dialog.kind === 'edit' ? dialog.response : undefined}
          onClose={close}
          onSaved={(saved) => {
            setShownId(saved.id);
            notifySuccess(
              dialog.kind === 'edit'
                ? `Відповідь № ${saved.outgoingNumber} збережено`
                : `Відповідь № ${saved.outgoingNumber} додано`,
            );
            close();
          }}
        />
      )}
      {dialog.kind === 'status' && (
        <DeliveryDialog
          app={app}
          response={dialog.response}
          onClose={close}
          onSaved={(saved) => {
            notifySuccess(`Статус відповіді № ${saved.outgoingNumber} збережено`);
            close();
          }}
        />
      )}
      {dialog.kind === 'clearStatus' && (
        <ConfirmDialog
          open
          danger
          title={`Очистити статус відповіді № ${dialog.response.outgoingNumber}?`}
          confirmLabel="Очистити"
          loading={update.isPending}
          onCancel={close}
          onConfirm={async () => {
            const { response } = dialog;
            try {
              await update.mutateAsync({
                id: response.id,
                input: {
                  version: response.version,
                  ...(response.emailSentAt && { emailSentAt: null }),
                  ...(response.handedOverAt && { handedOverAt: null }),
                },
              });
              close();
              notifySuccess(`Статус відповіді № ${response.outgoingNumber} очищено`);
            } catch (e) {
              notifyError(toApiError(e).message);
            }
          }}
        >
          <p>Дати передачі відповіді замовнику буде прибрано.</p>
        </ConfirmDialog>
      )}
      {dialog.kind === 'clarify' && (
        <ClarificationDialog
          response={dialog.response}
          onClose={close}
          onSaved={(saved) => {
            notifySuccess(`Уточнення до відповіді № ${saved.outgoingNumber} збережено`);
            close();
          }}
        />
      )}
      {dialog.kind === 'cancelClarification' && (
        <CancelDocumentDialog
          title={`Скасувати уточнення до відповіді № ${dialog.response.outgoingNumber}?`}
          confirmLabel="Скасувати уточнення"
          note="Уточнення лишиться в картці закресленим, з причиною. Якщо ТУ ще не видано, їх строк знову призупиниться, доки не внесуть нове."
          onClose={close}
          onConfirm={(reason) =>
            cancelClarification.mutateAsync({
              id: dialog.response.id,
              input: { reason, version: dialog.response.version },
            })
          }
        />
      )}
      {dialog.kind === 'removeClarification' && (
        <ConfirmDialog
          open
          danger
          title={`Видалити уточнення до відповіді № ${dialog.response.outgoingNumber}?`}
          confirmLabel="Видалити"
          loading={update.isPending}
          onCancel={close}
          onConfirm={async () => {
            const { response } = dialog;
            try {
              await update.mutateAsync({
                id: response.id,
                input: { version: response.version, clarification: null },
              });
              close();
              notifySuccess(`Уточнення до відповіді № ${response.outgoingNumber} видалено`);
            } catch (e) {
              notifyError(toApiError(e).message);
            }
          }}
        >
          <p>
            Уточнення буде видалено назавжди. Якщо ТУ ще не видано, їх строк знову призупиниться,
            доки не внесуть нове.
          </p>
        </ConfirmDialog>
      )}
      {dialog.kind === 'cancel' && (
        <CancelDocumentDialog
          title={`Скасувати відповідь № ${dialog.response.outgoingNumber}?`}
          onClose={close}
          onConfirm={(reason) =>
            cancel.mutateAsync({
              id: dialog.response.id,
              input: { reason, version: dialog.response.version },
            })
          }
        />
      )}
      {dialog.kind === 'delete' && (
        <ConfirmDialog
          open
          danger
          title={`Видалити відповідь № ${dialog.response.outgoingNumber}?`}
          confirmLabel="Видалити"
          loading={remove.isPending}
          onCancel={close}
          onConfirm={async () => {
            const { response } = dialog;
            try {
              await remove.mutateAsync({ id: response.id, version: response.version });
              close();
              notifySuccess(`Відповідь № ${response.outgoingNumber} видалено`);
            } catch (e) {
              notifyError(toApiError(e).message);
            }
          }}
        >
          <p>Відповідь і всі її файли буде видалено назавжди. Цю дію не можна скасувати.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
