import {
  type ApplicationDto,
  type BillDto,
  type BillLineDto,
  billLineName,
  formatHryvnias,
  fromKopecks,
  toKopecks,
} from '@tu-registry/shared';
import clsx from 'clsx';
import { type ReactNode, useState } from 'react';
import { canDeleteDocument, canManageDocuments, canRestoreDocument } from '@/features/applications';
import { useCurrentUser } from '@/features/auth';
import { useInvoices } from '@/features/invoices';
import {
  CancelDocumentDialog,
  CancellationNote,
  documentStyles as styles,
  PagedDocument,
} from '@/features/documents';
import { toApiError } from '@/shared/api/apiError';
import { formatCalendarDate } from '@/shared/lib/format';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { openPdf } from '@/shared/lib/pdf';
import {
  Badge,
  Button,
  CardFooter,
  ConfirmDialog,
  IconButton,
  LoadFailed,
  Spinner,
  Table,
} from '@/shared/ui';
import { BillDialog } from './BillDialog';
import { ScanCell } from './LineScan';
import { billTitle, noFreeInvoice } from './billForm';
import tabStyles from './BillTab.module.scss';
import {
  useBills,
  useCancelBill,
  useDeleteBill,
  useIssueBillLine,
  useRestoreBill,
} from './queries';

type DialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; bill: BillDto }
  | { kind: 'payments'; bill: BillDto; key: string }
  | { kind: 'cancel'; bill: BillDto }
  | { kind: 'delete'; bill: BillDto };

/** «№ 1111 від 23.11.26»: the bill's number and date, short. */
function billText(line: BillLineDto) {
  const date = line.billDate && formatCalendarDate(line.billDate).replace(/\.\d{2}(\d{2})$/, '.$1');
  if (line.billNumber && date) return `№ ${line.billNumber} від ${date}`;
  if (line.billNumber) return `№ ${line.billNumber}`;
  return date ? `від ${date}` : 'скан';
}

/** What a line's payments amount to: nothing, part of its sum with VAT, all of it. */
function paymentStatus(line: BillLineDto) {
  if (line.paid === 0) {
    return <Badge>Не сплачено</Badge>;
  }
  if (line.amount !== null && toKopecks(line.paid) < toKopecks(line.amount)) {
    return <Badge tone="info">Частково</Badge>;
  }
  return <Badge tone="success">Сплачено</Badge>;
}

/**
 * One bill as a table (2026-11-25): a row per work — the bill's number and date, the sum with VAT,
 * what was paid and when, the payment's status, the scan; the totals with paid and left below.
 */
function BillView({
  app,
  bill,
  footer,
  onPayments,
  onIssue,
  onOpenIssued,
}: {
  app: ApplicationDto;
  bill: BillDto;
  footer: ReactNode;
  /** A line's payments, their own action (decision 90); absent when the bill may not change. */
  onPayments?: (key: string) => void;
  /** «Сформувати рахунок» (2026-12-20); absent when the bill may not change. */
  onIssue?: (line: BillLineDto) => void;
  /** The bill made, printed again as it was made. */
  onOpenIssued: (line: BillLineDto) => void;
}) {
  const paid = bill.lines.reduce((sum, line) => sum + toKopecks(line.paid), 0);
  /** A line whose bill may be made (or made again): one with a sum in the calculation. */
  const canIssue = (line: BillLineDto) => !!onIssue && line.amount !== null && line.amount > 0;
  const left = toKopecks(bill.totals.total) - paid;
  return (
    <div className={tabStyles.view}>
      <h3 className={tabStyles.summary}>
        {bill.standard
          ? `Стандартне приєднання, договір № ${bill.contractNumber ?? '—'}`
          : `Додаткова угода ${bill.agreementNumber === null ? '—' : `№ ${bill.agreementNumber}`}`}
      </h3>
      {/* A tripartite agreement's bill goes to its payer (2026-11-29). */}
      {bill.payer && <p className={tabStyles.payer}>Платник: {bill.payer}</p>}
      {bill.cancellation && <CancellationNote cancellation={bill.cancellation} />}
      {bill.lines.length === 0 ? (
        <p className={styles.muted}>У розрахунку немає робіт.</p>
      ) : (
        <Table caption={`Роботи рахунку ${billTitle(bill)}`}>
          <thead>
            <tr>
              <th>Робота</th>
              <th>Рахунок</th>
              <th className={tabStyles.num}>Сума з ПДВ</th>
              <th className={tabStyles.num}>Сплачено</th>
              <th>Дата оплати</th>
              <th>Статус</th>
            </tr>
          </thead>
          <tbody>
            {bill.lines.map((line) => (
              <tr key={line.key} aria-label={line.name}>
                <td className={tabStyles.work}>
                  {line.name}
                  {line.amount === null && (
                    <span className={tabStyles.sub}>немає в розрахунку</span>
                  )}
                </td>
                <td>
                  {line.billNumber || line.billDate || line.scan ? (
                    <ScanCell
                      app={app}
                      bill={bill}
                      target={{ key: line.key }}
                      name={line.name}
                      scan={line.scan}
                    >
                      {billText(line)}
                    </ScanCell>
                  ) : (
                    !onIssue && <span className={tabStyles.muted}>не виставлено</span>
                  )}
                  {/*
                    The registry's own bill with the NBU QR code (2026-12-20); made again once
                    its data changed.
                  */}
                  {line.issue && !(line.issueOutdated && canIssue(line)) ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className={styles.eventAction}
                      aria-label={`Відкрити рахунок на оплату: ${line.name}`}
                      onClick={() => onOpenIssued(line)}
                    >
                      Рахунок PDF
                    </Button>
                  ) : (
                    canIssue(line) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className={styles.eventAction}
                        aria-label={`Сформувати рахунок: ${line.name}`}
                        onClick={() => onIssue!(line)}
                      >
                        Сформувати рахунок
                      </Button>
                    )
                  )}
                  {line.issueOutdated && (
                    <span className={tabStyles.warning}>
                      Дані змінились після формування рахунку
                      {canIssue(line) ? ': сформуйте його заново' : ''}
                    </span>
                  )}
                </td>
                <td className={tabStyles.num}>
                  {line.amount === null ? '—' : formatHryvnias(line.amount)}
                </td>
                {/* Paid in parts (2026-12-01): a payment a row; its sum opens its receipt. */}
                <td className={tabStyles.num}>
                  {line.payments.length === 0 ? (
                    onPayments && line.amount !== null ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className={styles.eventAction}
                        aria-label={`Внести оплату: ${line.name}`}
                        onClick={() => onPayments(line.key)}
                      >
                        Внести оплату
                      </Button>
                    ) : (
                      '—'
                    )
                  ) : (
                    line.payments.map((payment, at) => (
                      <span key={payment.id} className={tabStyles.payment}>
                        <ScanCell
                          app={app}
                          bill={bill}
                          target={{ key: line.key, paymentId: payment.id }}
                          name={`${line.name}, оплата ${at + 1}`}
                          scan={payment.receipt}
                        >
                          {payment.amount === null ? '—' : formatHryvnias(payment.amount)}
                        </ScanCell>
                      </span>
                    ))
                  )}
                  {line.payments.length > 1 && (
                    <span className={tabStyles.sub}>разом {formatHryvnias(line.paid)}</span>
                  )}
                  {/* Another part, or a correction: the same action. */}
                  {onPayments && line.payments.length > 0 && (
                    <span className={styles.eventValue}>
                      <IconButton
                        icon="pencil"
                        className={styles.eventEdit}
                        label={`Змінити оплату: ${line.name}`}
                        onClick={() => onPayments(line.key)}
                      />
                    </span>
                  )}
                </td>
                {/* Plain text (2026-11-26): the sum paid opens the receipt. */}
                <td>
                  {line.payments.length === 0
                    ? '—'
                    : line.payments.map((payment) => (
                        <span key={payment.id} className={tabStyles.payment}>
                          {payment.date ? formatCalendarDate(payment.date) : '—'}
                        </span>
                      ))}
                </td>
                <td>{paymentStatus(line)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <dl className={tabStyles.totals}>
        <div className={tabStyles.grandTotal}>
          <dt>Загальна вартість:</dt>
          <dd>{formatHryvnias(bill.totals.total)}</dd>
        </div>
        <div className={tabStyles.paid}>
          <dt>Сплачено:</dt>
          <dd>{formatHryvnias(fromKopecks(paid))}</dd>
        </div>
        {/* Paid exactly: no remainder line (2026-11-27). */}
        {left !== 0 && (
          <div className={left > 0 ? tabStyles.left : undefined}>
            <dt>{left < 0 ? 'Переплата:' : 'Залишок:'}</dt>
            <dd>{formatHryvnias(fromKopecks(Math.abs(left)))}</dd>
          </div>
        )}
      </dl>
      {footer}
    </div>
  );
}

/**
 * The «Рахунок» tab of the card: one bill at a time, ‹ › page through all of them in the order
 * made; ＋ adds another — only while a valid calculation has no valid bill yet (2026-12-13; the
 * server checks too), else it is inactive and says why.
 */
export function BillTab({ app }: { app: ApplicationDto }) {
  const user = useCurrentUser();
  const list = useBills(app.id);
  const invoices = useInvoices(app.id);
  const cancel = useCancelBill(app.id);
  const restore = useRestoreBill(app.id);
  const remove = useDeleteBill(app.id);
  const issue = useIssueBillLine(app.id);
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });
  const [shownId, setShownId] = useState<string | null>(null);
  const close = () => setDialog({ kind: 'none' });
  const manage = canManageDocuments(app, user);

  // The tab opens within the click (see openPdf), the PDF follows; a line not yet made, or one
  // whose bill is out of date, is made by the server first (the same number when it had one).
  const openIssued = (bill: BillDto, line: BillLineDto, make: boolean) =>
    openPdf(
      async () => {
        const made = make
          ? (await issue.mutateAsync({ id: bill.id, key: line.key })).lines.find(
              (row) => row.key === line.key,
            )?.issue
          : line.issue;
        if (!made) throw new Error('Рахунок не сформовано');
        return (await import('./billPdf')).billPdf(made);
      },
      `Рахунок ${line.issue?.number ?? line.name}.pdf`,
    ).catch((error: unknown) => notifyError(toApiError(error).message));

  if (list.isPending) return <Spinner label="Завантаження рахунків…" />;
  if (list.isError) return <LoadFailed error={list.error} onRetry={() => list.refetch()} />;

  const bills = list.data;
  // The bill paged to; the latest valid one (or the latest) until the user pages.
  const shown =
    bills.find((bill) => bill.id === shownId) ??
    bills.findLast((bill) => !bill.cancellation) ??
    bills.at(-1);
  const position = shown ? bills.indexOf(shown) : -1;
  // Until the calculations are loaded, nothing to add a bill to yet.
  const blocked = invoices.data ? noFreeInvoice(invoices.data, bills) : 'Завантаження розрахунків…';
  const addButton = manage && (
    <IconButton
      icon="plus"
      label="Додати рахунок"
      title={blocked ?? undefined}
      disabled={!!blocked}
      onClick={() => setDialog({ kind: 'create' })}
    />
  );

  return (
    <>
      {shown ? (
        <PagedDocument
          title={`Рахунок ${billTitle(shown)}`}
          badge={shown.cancellation && <Badge tone="danger">Скасовано</Badge>}
          pager={{
            position,
            count: bills.length,
            onMove: (index) => setShownId(bills[index]!.id),
            previous: 'Попередній рахунок',
            next: 'Наступний рахунок',
          }}
          add={addButton}
        >
          <section
            aria-label={`Рахунок ${billTitle(shown)}`}
            className={clsx(tabStyles.document, shown.cancellation && tabStyles.cancelled)}
          >
            <BillView
              app={app}
              bill={shown}
              onPayments={
                manage && !shown.cancellation
                  ? (key) => setDialog({ kind: 'payments', bill: shown, key })
                  : undefined
              }
              onIssue={
                manage && !shown.cancellation
                  ? (line) => void openIssued(shown, line, true)
                  : undefined
              }
              onOpenIssued={(line) => void openIssued(shown, line, false)}
              footer={
                <div className={clsx(styles.frameFooter, tabStyles.footer)}>
                  <div className={styles.frameFooterEnd}>
                    <div className={styles.frameActions}>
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
        </PagedDocument>
      ) : (
        <>
          <p className={styles.muted}>Рахунків ще немає.</p>
          <CardFooter actions={addButton} />
        </>
      )}

      {(dialog.kind === 'create' || dialog.kind === 'edit' || dialog.kind === 'payments') && (
        <BillDialog
          app={app}
          // The bill as it is now: a scan changed in the dialog bumps its version.
          bill={
            dialog.kind === 'create'
              ? undefined
              : (bills.find((bill) => bill.id === dialog.bill.id) ?? dialog.bill)
          }
          paymentsOf={dialog.kind === 'payments' ? dialog.key : undefined}
          onClose={close}
          onSaved={(saved) => {
            notifySuccess(
              dialog.kind === 'payments'
                ? `Оплату збережено: ${billLineName(dialog.key)}`
                : `Рахунок ${billTitle(saved)} ${dialog.kind === 'edit' ? 'збережено' : 'додано'}`,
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
