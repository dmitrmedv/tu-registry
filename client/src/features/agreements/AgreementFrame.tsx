import type { AgreementDto, ApplicationDto, ContractDto } from '@tu-registry/shared';
import { constructionTotal, formatHryvnias } from '@tu-registry/shared';
import { useState } from 'react';
import { canDeleteDocument, canManageDocuments } from '@/features/applications';
import { useCurrentUser } from '@/features/auth';
import { useBills } from '@/features/bills';
import {
  CancelDocumentDialog,
  CancellationNote,
  DocumentFrame,
  documentStyles as styles,
} from '@/features/documents';
import { toApiError } from '@/shared/api/apiError';
import { formatCalendarDate } from '@/shared/lib/format';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { downloadFile } from '@/shared/lib/pdf';
import {
  Badge,
  Button,
  ConfirmDialog,
  DataList,
  DataRow,
  IconButton,
  LoadFailed,
  Spinner,
} from '@/shared/ui';
import { AgreementDialog } from './AgreementDialog';
import frameStyles from './AgreementFrame.module.scss';
import { agreementTitle, billedInvoices } from './agreementForm';
import { useAgreements, useCancelAgreement, useDeleteAgreement } from './queries';

type DialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; agreement: AgreementDto }
  | { kind: 'cancel'; agreement: AgreementDto }
  | { kind: 'delete'; agreement: AgreementDto };

/**
 * «Додаткова угода» beside the contract (agreed 2026-11-27): the contract's agreements one at a
 * time, the latest valid first; ‹ › page through them. Each is downloaded as a Word document.
 */
export function AgreementFrame({ app, contract }: { app: ApplicationDto; contract: ContractDto }) {
  const user = useCurrentUser();
  const agreements = useAgreements(app.id);
  // An agreement is drawn up on a bill, the bill on the calculation (2026-12-12).
  const bills = useBills(app.id);
  const cancel = useCancelAgreement(app.id);
  const remove = useDeleteAgreement(app.id);
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });
  const [shownId, setShownId] = useState<string | null>(null);
  const close = () => setDialog({ kind: 'none' });
  const manage = canManageDocuments(app, user) && !contract.cancellation;
  const canDelete = canDeleteDocument(app, user);

  if (agreements.isPending) {
    return (
      <DocumentFrame title="Додаткова угода">
        <Spinner label="Завантаження додаткових угод…" />
      </DocumentFrame>
    );
  }
  if (agreements.isError) {
    return (
      <DocumentFrame title="Додаткова угода">
        <LoadFailed error={agreements.error} onRetry={() => agreements.refetch()} />
      </DocumentFrame>
    );
  }

  const all = agreements.data;
  const list = all.filter((agreement) => agreement.contractId === contract.id);
  const shown =
    list.find((agreement) => agreement.id === shownId) ??
    list.findLast((agreement) => !agreement.cancellation) ??
    list.at(-1);
  const position = shown ? list.indexOf(shown) : -1;
  const billed = billedInvoices(bills.data ?? [], contract.id);
  const noBill =
    billed.size === 0 ? 'Спершу додайте рахунок: додаткова угода складається на його основі' : null;

  const download = async (agreement: AgreementDto) => {
    try {
      const word = await import('./agreementDocx');
      const doc = { agreement, contract };
      await downloadFile(() => word.agreementDocx(doc), word.agreementFileName(doc));
    } catch (e) {
      notifyError(`Не вдалося сформувати документ: ${toApiError(e).message}`);
    }
  };

  const dialogs = (
    <>
      {(dialog.kind === 'create' || dialog.kind === 'edit') && (
        <AgreementDialog
          app={app}
          contract={contract}
          agreements={all}
          billed={billed}
          agreement={dialog.kind === 'edit' ? dialog.agreement : undefined}
          onClose={close}
          onSaved={(saved) => {
            close();
            setShownId(saved.id);
            notifySuccess(
              dialog.kind === 'edit'
                ? `Додаткову угоду № ${saved.agreementNumber} змінено`
                : `Додаткову угоду № ${saved.agreementNumber} додано`,
            );
          }}
        />
      )}
      {dialog.kind === 'cancel' && (
        <CancelDocumentDialog
          title={`Скасувати додаткову угоду № ${dialog.agreement.agreementNumber}?`}
          confirmLabel="Скасувати угоду"
          note="Угода лишиться в картці з позначкою «Скасовано» і причиною; на розрахунок можна буде внести нову."
          onClose={close}
          onConfirm={async (reason) => {
            await cancel.mutateAsync({
              id: dialog.agreement.id,
              input: { reason, version: dialog.agreement.version },
            });
            notifySuccess(`Додаткову угоду № ${dialog.agreement.agreementNumber} скасовано`);
          }}
        />
      )}
      {dialog.kind === 'delete' && (
        <ConfirmDialog
          open
          danger
          title={`Видалити додаткову угоду № ${dialog.agreement.agreementNumber}?`}
          confirmLabel="Видалити"
          loading={remove.isPending}
          onCancel={close}
          onConfirm={async () => {
            const { agreement } = dialog;
            try {
              await remove.mutateAsync({ id: agreement.id, version: agreement.version });
              close();
              setShownId(null);
              notifySuccess(`Додаткову угоду № ${agreement.agreementNumber} видалено`);
            } catch (e) {
              notifyError(toApiError(e).message);
            }
          }}
        >
          <p>Додаткову угоду буде видалено назавжди. Цю дію не можна скасувати.</p>
        </ConfirmDialog>
      )}
    </>
  );

  if (!shown) {
    return (
      <DocumentFrame title="Додаткова угода">
        <div className={styles.frameEmpty}>
          {manage ? (
            <>
              <Button disabled={!!noBill} onClick={() => setDialog({ kind: 'create' })}>
                Додати додаткову угоду
              </Button>
              {noBill && <p className={styles.muted}>{noBill}.</p>}
            </>
          ) : (
            <p className={styles.muted}>Додаткових угод немає.</p>
          )}
        </div>
        {dialogs}
      </DocumentFrame>
    );
  }

  return (
    <DocumentFrame
      title="Додаткова угода"
      label={`Додаткова угода № ${shown.agreementNumber}`}
      cancelled={Boolean(shown.cancellation)}
      footer={
        <>
          <div className={styles.frameScans}>
            {/* The tripartite one's template is to come (2026-11-29). */}
            {shown.kind === 'REGULAR' && (
              <IconButton
                icon="download"
                label="Сформувати документ Word"
                onClick={() => download(shown)}
              />
            )}
          </div>
          <div className={styles.frameFooterEnd}>
            {list.length > 1 && (
              <div className={styles.frameActions}>
                <IconButton
                  icon="chevronLeft"
                  label="Попередня додаткова угода"
                  disabled={position === 0}
                  onClick={() => setShownId(list[position - 1]!.id)}
                />
                <IconButton
                  icon="chevronRight"
                  label="Наступна додаткова угода"
                  disabled={position === list.length - 1}
                  onClick={() => setShownId(list[position + 1]!.id)}
                />
              </div>
            )}
            <div className={styles.frameActions}>
              {manage && (
                <IconButton
                  icon="plus"
                  label="Додати додаткову угоду"
                  title={noBill ?? undefined}
                  disabled={!!noBill}
                  onClick={() => setDialog({ kind: 'create' })}
                />
              )}
              {manage && !shown.cancellation && (
                <>
                  <IconButton
                    icon="pencil"
                    label="Редагувати додаткову угоду"
                    onClick={() => setDialog({ kind: 'edit', agreement: shown })}
                  />
                  <IconButton
                    icon="ban"
                    label="Скасувати додаткову угоду"
                    tone="danger"
                    onClick={() => setDialog({ kind: 'cancel', agreement: shown })}
                  />
                </>
              )}
              {canDelete && (
                <IconButton
                  icon="trash"
                  label="Видалити додаткову угоду"
                  tone="danger"
                  onClick={() => setDialog({ kind: 'delete', agreement: shown })}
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
        <DataRow label="Додаткова угода">{agreementTitle(shown)}</DataRow>
        {shown.kind === 'TRIPARTITE' && (
          <>
            <DataRow label="Вид">Тристороння</DataRow>
            <DataRow label="Платник">{shown.payer}</DataRow>
          </>
        )}
        <DataRow label="Вартість приєднання">{formatHryvnias(shown.amount)}</DataRow>
        {/* A later queue: the whole construction's cost so far (2026-11-29). */}
        {shown.kind === 'REGULAR' && shown.agreementNumber > 1 && (
          <DataRow label="Загальна вартість будівництва">
            {formatHryvnias(constructionTotal(shown, all))}
          </DataRow>
        )}
        <DataRow label="Строк приєднання">
          {shown.term && `до ${formatCalendarDate(shown.term)}`}
        </DataRow>
        <DataRow label="Підписант виконавця">{shown.signer.name}</DataRow>
        {shown.customerParty && <DataRow label="Замовник в особі">{shown.customerParty}</DataRow>}
        {shown.customerDetails && (
          <DataRow label="Реквізити замовника">
            <span className={frameStyles.details}>{shown.customerDetails}</span>
          </DataRow>
        )}
      </DataList>
      {shown.cancellation && <CancellationNote cancellation={shown.cancellation} />}
      {dialogs}
    </DocumentFrame>
  );
}
