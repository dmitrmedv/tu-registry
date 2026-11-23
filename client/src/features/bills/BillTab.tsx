import {
  type ApplicationDto,
  type BillDto,
  type BillLineDto,
  BILL_VAT_PERCENT,
  formatHryvnias,
} from '@tu-registry/shared';
import clsx from 'clsx';
import { type ReactNode, useState } from 'react';
import { canDeleteDocument, canManageDocuments, canRestoreDocument } from '@/features/applications';
import { useCurrentUser } from '@/features/auth';
import {
  CancelDocumentDialog,
  CancellationNote,
  DocumentFrame,
  documentStyles as styles,
} from '@/features/documents';
import { toApiError } from '@/shared/api/apiError';
import { formatCalendarDate, formatDateTime } from '@/shared/lib/format';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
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
import { BillDialog } from './BillDialog';
import { LineScan } from './LineScan';
import { billTitle } from './billForm';
import tabStyles from './BillTab.module.scss';
import { useBills, useCancelBill, useDeleteBill, useRestoreBill } from './queries';

type DialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; bill: BillDto }
  | { kind: 'cancel'; bill: BillDto }
  | { kind: 'delete'; bill: BillDto };

/** «Рахунок № 12 від 20.11.2026 · Оплачено 1 200,12 грн 23.11.2026»: what was entered. */
function lineDetails(line: BillLineDto) {
  const bill = [
    line.billNumber && `№ ${line.billNumber}`,
    line.billDate && `від ${formatCalendarDate(line.billDate)}`,
  ].filter(Boolean);
  const paid = [
    line.paidAmount !== null && formatHryvnias(line.paidAmount),
    line.paidDate && formatCalendarDate(line.paidDate),
  ].filter(Boolean);
  return [
    bill.length > 0 ? `Рахунок ${bill.join(' ')}` : 'Рахунок не виставлено',
    paid.length > 0 ? `оплачено ${paid.join(' ')}` : 'не оплачено',
  ].join(' · ');
}

/**
 * One bill, as the calculation (2026-11-23): on the left «Загальна інформація» — the agreement,
 * the contract, when it was entered, the cancellation; on the right its lines with their sums and
 * what was billed and paid, the totals with the VAT, the buttons at the bottom.
 */
function BillView({
  app,
  bill,
  editable,
  footer,
}: {
  app: ApplicationDto;
  bill: BillDto;
  /** The line scans may change. */
  editable: boolean;
  footer: ReactNode;
}) {
  return (
    <div className={tabStyles.view}>
      <div className={tabStyles.columns}>
        <DocumentFrame title="Загальна інформація">
          <DataList labels="fixed">
            <DataRow label="Додаткова угода">
              {bill.agreementNumber === null ? '—' : `№ ${bill.agreementNumber}`}
            </DataRow>
            <DataRow label="Договір">
              {bill.contractNumber
                ? `№ ${bill.contractNumber} від ${formatCalendarDate(bill.contractDate!)}`
                : '—'}
            </DataRow>
            <DataRow label="Внесено">{formatDateTime(bill.createdAt)}</DataRow>
          </DataList>
          {bill.cancellation && <CancellationNote cancellation={bill.cancellation} />}
        </DocumentFrame>
        <div className={tabStyles.lines}>
          {bill.lines.length === 0 && <p className={styles.muted}>У розрахунку немає робіт.</p>}
          {bill.lines.map((line) => (
            <section key={line.key} aria-label={line.name} className={tabStyles.line}>
              <h4 className={tabStyles.lineTitle}>
                <span>{line.name}</span>
                <span className={clsx(line.amount === null && tabStyles.gone)}>
                  {line.amount === null ? 'немає в розрахунку' : formatHryvnias(line.amount)}
                </span>
              </h4>
              <div className={tabStyles.lineFoot}>
                <p className={tabStyles.details}>{lineDetails(line)}</p>
                <LineScan app={app} bill={bill} line={line} editable={editable} />
              </div>
            </section>
          ))}
          <dl className={tabStyles.totals}>
            <div>
              <dt>Всього без ПДВ:</dt>
              <dd>{formatHryvnias(bill.totals.net)}</dd>
            </div>
            <div>
              <dt>ПДВ {BILL_VAT_PERCENT}%:</dt>
              <dd>{formatHryvnias(bill.totals.vat)}</dd>
            </div>
            <div className={tabStyles.grandTotal}>
              <dt>Разом:</dt>
              <dd>{formatHryvnias(bill.totals.total)}</dd>
            </div>
          </dl>
          {footer}
        </div>
      </div>
    </div>
  );
}

/**
 * The «Рахунок» tab of the card: one bill at a time, ‹ › page through all of them in the order
 * made; ＋ adds another (one valid per additional agreement, the server checks).
 */
export function BillTab({ app }: { app: ApplicationDto }) {
  const user = useCurrentUser();
  const list = useBills(app.id);
  const cancel = useCancelBill(app.id);
  const restore = useRestoreBill(app.id);
  const remove = useDeleteBill(app.id);
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });
  const [shownId, setShownId] = useState<string | null>(null);
  const close = () => setDialog({ kind: 'none' });
  const manage = canManageDocuments(app, user);

  if (list.isPending) return <Spinner label="Завантаження рахунків…" />;
  if (list.isError) return <LoadFailed error={list.error} onRetry={() => list.refetch()} />;

  const bills = list.data;
  // The bill paged to; the latest valid one (or the latest) until the user pages.
  const shown =
    bills.find((bill) => bill.id === shownId) ??
    bills.findLast((bill) => !bill.cancellation) ??
    bills.at(-1);
  const position = shown ? bills.indexOf(shown) : -1;
  const addButton = manage && (
    <IconButton icon="plus" label="Додати рахунок" onClick={() => setDialog({ kind: 'create' })} />
  );

  return (
    <>
      {shown ? (
        <section
          aria-label={`Рахунок ${billTitle(shown)}`}
          className={clsx(tabStyles.document, shown.cancellation && tabStyles.cancelled)}
        >
          {shown.cancellation && (
            <span className={tabStyles.badge}>
              <Badge tone="danger">Скасовано</Badge>
            </span>
          )}
          <BillView
            app={app}
            bill={shown}
            editable={manage && !shown.cancellation}
            footer={
              <div className={clsx(styles.frameFooter, tabStyles.footer)}>
                <div className={styles.frameFooterEnd}>
                  {bills.length > 1 && (
                    <div className={styles.frameActions}>
                      <span className={tabStyles.position}>
                        {position + 1} з {bills.length}
                      </span>
                      <IconButton
                        icon="chevronLeft"
                        label="Попередній рахунок"
                        disabled={position === 0}
                        onClick={() => setShownId(bills[position - 1]!.id)}
                      />
                      <IconButton
                        icon="chevronRight"
                        label="Наступний рахунок"
                        disabled={position === bills.length - 1}
                        onClick={() => setShownId(bills[position + 1]!.id)}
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
                          onClick={() => setDialog({ kind: 'edit', bill: shown })}
                        />
                        <IconButton
                          icon="ban"
                          label="Скасувати"
                          tone="danger"
                          onClick={() => setDialog({ kind: 'cancel', bill: shown })}
                        />
                      </>
                    )}
                    {shown.cancellation && canRestoreDocument(app, user) && (
                      <IconButton
                        icon="restore"
                        label="Відновити"
                        loading={restore.isPending}
                        onClick={async () => {
                          try {
                            await restore.mutateAsync({ id: shown.id, version: shown.version });
                            notifySuccess(`Рахунок ${billTitle(shown)} відновлено`);
                          } catch (e) {
                            notifyError(toApiError(e).message);
                          }
                        }}
                      />
                    )}
                    {canDeleteDocument(app, user) && (
                      <IconButton
                        icon="trash"
                        label="Видалити"
                        tone="danger"
                        onClick={() => setDialog({ kind: 'delete', bill: shown })}
                      />
                    )}
                  </div>
                </div>
              </div>
            }
          />
        </section>
      ) : (
        <>
          <p className={styles.muted}>Рахунків ще немає.</p>
          <CardFooter actions={addButton} />
        </>
      )}

      {(dialog.kind === 'create' || dialog.kind === 'edit') && (
        <BillDialog
          app={app}
          bill={dialog.kind === 'edit' ? dialog.bill : undefined}
          onClose={close}
          onSaved={(saved) => {
            notifySuccess(
              `Рахунок ${billTitle(saved)} ${dialog.kind === 'edit' ? 'збережено' : 'додано'}`,
            );
            setShownId(saved.id);
            close();
          }}
        />
      )}
      {dialog.kind === 'delete' && (
        <ConfirmDialog
          open
          danger
          title={`Видалити рахунок ${billTitle(dialog.bill)}?`}
          confirmLabel="Видалити"
          loading={remove.isPending}
          onCancel={close}
          onConfirm={async () => {
            const { bill } = dialog;
            try {
              await remove.mutateAsync({ id: bill.id, version: bill.version });
              close();
              setShownId(null);
              notifySuccess(`Рахунок ${billTitle(bill)} видалено`);
            } catch (e) {
              notifyError(toApiError(e).message);
            }
          }}
        >
          <p>Рахунок і його скани буде видалено назавжди. Цю дію не можна скасувати.</p>
        </ConfirmDialog>
      )}
      {dialog.kind === 'cancel' && (
        <CancelDocumentDialog
          title={`Скасувати рахунок ${billTitle(dialog.bill)}?`}
          onClose={close}
          onConfirm={(reason) =>
            cancel.mutateAsync({
              id: dialog.bill.id,
              input: { reason, version: dialog.bill.version },
            })
          }
        />
      )}
    </>
  );
}
