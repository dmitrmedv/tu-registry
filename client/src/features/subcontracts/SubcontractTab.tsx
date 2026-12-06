import type { ApplicationDto, SubcontractDto, SubcontractFileKind } from '@tu-registry/shared';
import { formatHryvnias } from '@tu-registry/shared';
import { useState } from 'react';
import { canDeleteDocument, canManageDocuments, canRestoreDocument } from '@/features/applications';
import { useCurrentUser } from '@/features/auth';
import { useTechnicalConditions } from '@/features/technicalConditions';
import {
  CancelDocumentDialog,
  DocumentFrame,
  DocumentNotes,
  documentStyles as styles,
} from '@/features/documents';
import { toApiError } from '@/shared/api/apiError';
import { formatCalendarDate, formatDateTime } from '@/shared/lib/format';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { downloadFile, openPdf } from '@/shared/lib/pdf';
import {
  Badge,
  Button,
  CardFooter,
  ConfirmDialog,
  DataList,
  DataRow,
  IconButton,
  LoadFailed,
  Spinner,
} from '@/shared/ui';
import { subcontractsApi } from './api';
import {
  useCancelSubcontract,
  useDeleteSubcontract,
  useRestoreSubcontract,
  useSubcontracts,
} from './queries';
import { SubcontractDialog } from './SubcontractDialog';
import tabStyles from './SubcontractTab.module.scss';

type DialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; subcontract: SubcontractDto }
  | { kind: 'cancel'; subcontract: SubcontractDto }
  | { kind: 'delete'; subcontract: SubcontractDto };

const titleOf = (subcontract: SubcontractDto) =>
  `№ ${subcontract.contractNumber} від ${formatCalendarDate(subcontract.contractDate)}`;

const FILE_LABELS: Record<SubcontractFileKind, string> = {
  scan: 'Переглянути скан договору субпідряду',
  estimate: 'Завантажити кошторис (.imd)',
  estimateScan: 'Переглянути скан кошторису',
};

/**
 * The «Субпідряд» tab of the card (2026-12-01): the valid subcontract first, cancelled ones paged
 * with ‹ ›. ＋ adds a new one only while there is no valid one (the server enforces it too).
 */
export function SubcontractTab({ app }: { app: ApplicationDto }) {
  const user = useCurrentUser();
  const list = useSubcontracts(app.id);
  const cancel = useCancelSubcontract(app.id);
  const restore = useRestoreSubcontract(app.id);
  const remove = useDeleteSubcontract(app.id);
  // The object's address for the Word document: from the TU the subcontract was made after.
  const tus = useTechnicalConditions(app.id);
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
  const openFile = (subcontract: SubcontractDto, kind: SubcontractFileKind) => {
    const load = () => subcontractsApi.file(app.id, subcontract.id, kind);
    const name = subcontract[kind]?.name ?? '';
    return run(() => (kind === 'estimate' ? downloadFile(load, name) : openPdf(load, name)));
  };

  // The Word document from the subcontract as saved: always as its data stand (2026-12-02).
  const download = (subcontract: SubcontractDto) =>
    run(async () => {
      const tu = tus.data?.find((row) => row.id === subcontract.technicalConditionsId);
      const word = await import('./subcontractDocx');
      const doc = { subcontract, address: tu?.address ?? '____________________' };
      await downloadFile(() => word.subcontractDocx(doc), word.subcontractFileName(subcontract));
    });

  if (list.isPending) return <Spinner label="Завантаження договорів субпідряду…" />;
  if (list.isError) return <LoadFailed error={list.error} onRetry={() => list.refetch()} />;

  const subcontracts = list.data;
  const valid = subcontracts.find((row) => !row.cancellation);
  const shown = subcontracts.find((row) => row.id === shownId) ?? valid ?? subcontracts.at(-1);
  const position = shown ? subcontracts.indexOf(shown) : -1;
  const addButton = manage && !valid && (
    <IconButton
      icon="plus"
      label="Додати договір субпідряду"
      onClick={() => setDialog({ kind: 'create' })}
    />
  );

  return (
    <>
      {shown ? (
        <DocumentFrame
          title="Договір субпідряду"
          label={`Договір субпідряду ${titleOf(shown)}`}
          cancelled={Boolean(shown.cancellation)}
          footer={
            <>
              <div className={styles.frameScans}>
                {(['scan', 'estimate', 'estimateScan'] as const).map(
                  (kind) =>
                    shown[kind] && (
                      <IconButton
                        key={kind}
                        icon={kind === 'estimate' ? 'download' : 'eye'}
                        label={FILE_LABELS[kind]}
                        title={shown[kind].name}
                        onClick={() => openFile(shown, kind)}
                      />
                    ),
                )}
              </div>
              <div className={styles.frameFooterEnd}>
                {subcontracts.length > 1 && (
                  <div className={styles.frameActions}>
                    <IconButton
                      icon="chevronLeft"
                      label="Попередній договір субпідряду"
                      disabled={position === 0}
                      onClick={() => setShownId(subcontracts[position - 1]!.id)}
                    />
                    <IconButton
                      icon="chevronRight"
                      label="Наступний договір субпідряду"
                      disabled={position === subcontracts.length - 1}
                      onClick={() => setShownId(subcontracts[position + 1]!.id)}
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
                        onClick={() => setDialog({ kind: 'edit', subcontract: shown })}
                      />
                      <IconButton
                        icon="ban"
                        label="Скасувати"
                        tone="danger"
                        onClick={() => setDialog({ kind: 'cancel', subcontract: shown })}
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
                          `Договір субпідряду № ${shown.contractNumber} відновлено`,
                        )
                      }
                    />
                  )}
                  {canDeleteDocument(app, user) && (
                    <IconButton
                      icon="trash"
                      label="Видалити"
                      tone="danger"
                      onClick={() => setDialog({ kind: 'delete', subcontract: shown })}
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
            <DataRow label="Договір">{titleOf(shown)}</DataRow>
            <DataRow label="Субпідрядник">
              {shown.subcontractor.name}
              <span className={styles.muted}>
                {shown.subcontractor.vatPayer ? ' · платник ПДВ' : ' · єдиний податок'}
              </span>
            </DataRow>
            <DataRow label="Сума договору">{formatHryvnias(shown.amount)}</DataRow>
            <DataRow label="Днів на виконання">{shown.workDays}</DataRow>
            <DataRow label="Строк виконання">{formatCalendarDate(shown.dueDate)}</DataRow>
            <DataRow label="Підписант">{shown.signer.name ?? '—'}</DataRow>
            <DataRow label="Внесено">{formatDateTime(shown.createdAt)}</DataRow>
          </DataList>
          {!shown.cancellation && (
            <div className={tabStyles.word}>
              <Button disabled={tus.isPending} onClick={() => download(shown)}>
                Завантажити договір
              </Button>
            </div>
          )}
          <DocumentNotes
            cancellation={shown.cancellation}
            previousScans={[]}
            onOpenScan={() => {}}
          />
        </DocumentFrame>
      ) : (
        <>
          <p className={styles.muted}>Договір субпідряду ще не внесено.</p>
          <CardFooter actions={addButton} />
        </>
      )}

      {(dialog.kind === 'create' || dialog.kind === 'edit') && (
        <SubcontractDialog
          app={app}
          subcontract={dialog.kind === 'edit' ? dialog.subcontract : undefined}
          onClose={close}
          onSaved={(saved) => {
            notifySuccess(
              `Договір субпідряду № ${saved.contractNumber} ${dialog.kind === 'edit' ? 'збережено' : 'додано'}`,
            );
            close();
          }}
        />
      )}
      {dialog.kind === 'delete' && (
        <ConfirmDialog
          open
          danger
          title={`Видалити договір субпідряду № ${dialog.subcontract.contractNumber}?`}
          confirmLabel="Видалити"
          loading={remove.isPending}
          onCancel={close}
          onConfirm={async () => {
            const { subcontract } = dialog;
            try {
              await remove.mutateAsync({ id: subcontract.id, version: subcontract.version });
              close();
              notifySuccess(`Договір субпідряду № ${subcontract.contractNumber} видалено`);
            } catch (e) {
              notifyError(toApiError(e).message);
            }
          }}
        >
          <p>Договір і всі його файли буде видалено назавжди. Цю дію не можна скасувати.</p>
        </ConfirmDialog>
      )}
      {dialog.kind === 'cancel' && (
        <CancelDocumentDialog
          title={`Скасувати договір субпідряду № ${dialog.subcontract.contractNumber}?`}
          onClose={close}
          onConfirm={(reason) =>
            cancel.mutateAsync({
              id: dialog.subcontract.id,
              input: { reason, version: dialog.subcontract.version },
            })
          }
        />
      )}
    </>
  );
}
