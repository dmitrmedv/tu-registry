import {
  type ApplicationDto,
  entersTuInvoices,
  formatHryvnias,
  formatMonth,
  kyivCalendarDate,
  setsTuPrice,
  type TechnicalConditionsDto,
  type TuPaymentScanKind,
} from '@tu-registry/shared';
import clsx from 'clsx';
import { type ReactNode, useState } from 'react';
import { useNavigate } from 'react-router';
import { canDeleteDocument, canManageDocuments } from '@/features/applications';
import { useCurrentUser } from '@/features/auth';
import { usePriceProtocolInForce } from '@/features/priceProtocols';
import { DocumentFrame, documentStyles as styles } from '@/features/documents';
import { toApiError } from '@/shared/api/apiError';
import { formatCalendarDate } from '@/shared/lib/format';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { downloadFile, openPdf } from '@/shared/lib/pdf';
import { Button, ConfirmDialog, DataList, DataRow, IconButton } from '@/shared/ui';
import frameStyles from './TuPaymentFrame.module.scss';
import { tuPaymentApi } from './api';
import { SCAN_FIELDS } from './scanFields';
import { useDeleteTuPayment, useIssueTuPayment } from './queries';
import { TuPriceDialog } from './TuPriceDialog';
import { TuPaymentDialog, type TuPaymentStep } from './TuPaymentDialog';

const date = (value: string | null) => (value ? formatCalendarDate(value) : null);

type Props = {
  app: ApplicationDto;
  tu: TechnicalConditionsDto;
};

/**
 * «Оплата за технічні умови» next to the valid conditions (agreed 2026-11-19): the invoice,
 * the payment and the act, each its own block with its own actions (2026-12-11). The registrar or
 * an admin makes the invoice and deletes it while unpaid, a paid one an admin only (2026-12-22).
 */
export function TuPaymentFrame({ app, tu }: Props) {
  const user = useCurrentUser();
  const remove = useDeleteTuPayment(app.id, tu.id);
  const issue = useIssueTuPayment(app.id, tu.id);
  const [dialog, setDialog] = useState<'none' | TuPaymentStep | 'delete' | 'price'>('none');
  const close = () => setDialog('none');
  // The price is chosen in a dialog, the invoice has a page of its own (2026-12-23).
  const navigate = useNavigate();
  const openPage = () =>
    void navigate(`/applications/${app.id}/technical-conditions/${tu.id}/invoice`);
  const payment = tu.payment;
  const manage = canManageDocuments(app, user) && !tu.cancellation;
  // «Вартість ТУ» (2026-12-21): the item of the price protocol in force on the conditions' date
  // comes first, the invoice's sum is its price; without a protocol the invoice is entered as
  // before. Not changed once paid.
  const protocol = usePriceProtocolInForce(tu.preparedDate ?? kyivCalendarDate());
  const priceFirst = !tu.price && !!protocol.data;
  // The ВТВ sets it, not the registrar (2026-12-22).
  const setsPrice = manage && setsTuPrice(user.role);
  const changePrice = setsPrice && !payment?.paidDate;
  const noPrice = setsPrice
    ? 'Вартість ТУ ще не визначено.'
    : 'Вартість ТУ ще не визначено інженером.';
  // The invoice is someone else's (2026-12-21): the ВТВ engineer sees the price only.
  const showsInvoice = user.role !== 'ENGINEER';
  const entersInvoice = manage && entersTuInvoices(user.role);
  const deletesInvoice =
    !!payment &&
    (canDeleteDocument(app, user) ||
      (entersInvoice && !payment.paidDate && payment.paidAmount === null));

  const openScan = async (kind: TuPaymentScanKind, name: string) => {
    try {
      const load = () => tuPaymentApi.scanFile(app.id, tu.id, kind);
      // The Word document is downloaded; the scans open in a tab.
      await (kind === 'contractDocument' ? downloadFile(load, name) : openPdf(load, name));
    } catch (error) {
      notifyError(toApiError(error).message);
    }
  };
  /**
   * «Сформувати рахунок» (2026-12-20): the bill on payment with the NBU QR code, made once and
   * kept; then it is printed again as made. Once the payment or the conditions change so that
   * the bill says other, it is made again with the changes (the same number and date). The tab
   * opens at the click, the PDF follows.
   */
  // By the price protocol, a paid bill stays as made (2026-12-22).
  const outdated = !!payment?.issueOutdated && !(tu.price && payment.paidDate);
  const toForm = entersInvoice && (!payment?.issue || outdated);
  const openIssued = () =>
    openPdf(async () => {
      const made = toForm ? (await issue.mutateAsync()).payment?.issue : payment?.issue;
      if (!made) throw new Error('Рахунок не сформовано');
      return (await import('@/features/bills/billPdf')).billPdf(made);
    }, `Рахунок ${payment?.invoiceNumber}.pdf`).catch((error: unknown) =>
      notifyError(toApiError(error).message),
    );
  const confirmDelete = async () => {
    if (!payment) return;
    try {
      await remove.mutateAsync(payment.version);
      close();
      notifySuccess(
        payment.paidDate
          ? `Оплату за рахунком № ${payment.invoiceNumber} видалено`
          : `Рахунок № ${payment.invoiceNumber} видалено`,
      );
    } catch (error) {
      notifyError(toApiError(error).message);
    }
  };

  /** A file's icon at the bottom left of its block (decision 91). */
  const fileButton = (kind: TuPaymentScanKind, label: string) => {
    const file = payment?.[SCAN_FIELDS[kind]];
    return (
      file && (
        <IconButton
          key={kind}
          icon={kind === 'contractDocument' ? 'download' : 'eye'}
          label={label}
          title={`${label}: ${file.name}`}
          onClick={() => openScan(kind, file.name)}
        />
      )
    );
  };
  /** One stage of the payment: its rows, its files and its own actions at its bottom. */
  const block = (label: string, rows: ReactNode, files: ReactNode[], actions: ReactNode) => (
    <section aria-label={label} className={frameStyles.block}>
      {rows}
      {(files.some(Boolean) || actions) && (
        <div className={styles.frameFooter}>
          <div className={styles.frameScans}>{files}</div>
          {actions && <div className={styles.frameActions}>{actions}</div>}
        </div>
      )}
    </section>
  );
  /** A stage not entered yet: its action alone. */
  const emptyBlock = (label: string, action: string, step: TuPaymentStep, none: string) => (
    <section aria-label={label} className={clsx(frameStyles.block, frameStyles.blockEmpty)}>
      {manage ? (
        <Button onClick={() => setDialog(step)}>{action}</Button>
      ) : (
        <p className={styles.muted}>{none}</p>
      )}
    </section>
  );
  // ✏️ (2026-12-23): a bill made — its page, for the registrar and an admin; before that and for
  // the ВТВ — the price, until paid.
  const editsBill = entersInvoice && !!payment?.issue;
  const showsBill = showsInvoice && (entersInvoice || !!payment?.issue);
  /** Why the bill is to be made again, next to its button; nothing once paid. */
  const billHint = () => {
    if (!tu.price || payment?.paidDate) return null;
    // The conditions' date now falls under another protocol: its item is to be chosen first — by
    // the ВТВ, which sees the hint too (2026-12-22).
    if (protocol.data && protocol.data.id !== tu.price.protocolId && (setsPrice || entersInvoice)) {
      const reason = `На дату ТУ діє протокол цін від ${formatCalendarDate(protocol.data.approvedDate)}`;
      const choose = setsPrice
        ? 'оберіть пункт заново (олівець)'
        : 'інженер має обрати пункт заново';
      return `${reason}: ${choose}${entersInvoice ? ', потім сформуйте рахунок' : ''}`;
    }
    if (!entersInvoice || !payment?.issue || !outdated) return null;
    return payment.issue.amount !== tu.price.amount
      ? `Вартість змінилась: у рахунку ${formatHryvnias(payment.issue.amount)}, тепер ${formatHryvnias(tu.price.amount)}. Сформуйте рахунок заново`
      : 'Дані змінились після формування: сформуйте рахунок заново';
  };
  const hint = billHint();
  const price = tu.price && (
    <section
      aria-label="Вартість ТУ"
      className={clsx(
        frameStyles.price,
        showsInvoice ? frameStyles.priceAbove : frameStyles.priceAlone,
      )}
    >
      <DataList labels="fixed">
        <DataRow label="Протокол цін">
          № {tu.price.protocolNumber} від {formatCalendarDate(tu.price.protocolDate)}
        </DataRow>
        <DataRow label="Пункт">п. {tu.price.code}</DataRow>
        <DataRow label="Назва">{tu.price.name}</DataRow>
        <DataRow label="Вартість">{formatHryvnias(tu.price.amount)}</DataRow>
      </DataList>
      {(editsBill || changePrice || showsBill) && (
        <div className={clsx(styles.frameFooter, frameStyles.priceFooter)}>
          {showsBill && (
            <IconButton
              // To make — a blue ₴; made — an eye, as the conditions' «Перегляд».
              icon={toForm ? 'hryvnia' : 'eye'}
              tone={toForm ? 'primary' : 'default'}
              label={
                !toForm
                  ? 'Відкрити рахунок за ТУ'
                  : payment?.issue
                    ? 'Сформувати рахунок за ТУ заново'
                    : 'Сформувати рахунок за ТУ'
              }
              loading={issue.isPending}
              // The first time its number and date are entered on its page (2026-12-22).
              onClick={() => (payment?.issue ? void openIssued() : openPage())}
            />
          )}
          {showsInvoice && deletesInvoice && (
            <IconButton
              icon="trash"
              label="Видалити рахунок за ТУ"
              tone="danger"
              onClick={() => setDialog('delete')}
            />
          )}
          {hint && (
            <p role="status" className={clsx(frameStyles.warning, frameStyles.hint)}>
              {hint}
            </p>
          )}
          {(editsBill || changePrice) && (
            <div className={styles.frameActions}>
              <IconButton
                icon="pencil"
                label={editsBill ? 'Редагувати рахунок за ТУ' : 'Змінити вартість ТУ'}
                onClick={() => (editsBill ? openPage() : setDialog('price'))}
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
  const hasContract =
    payment &&
    (payment.contractNumber !== null || payment.contractDocument || payment.contractScan);

  // Made by the price, the bill says its number and date itself: no block of its own (2026-12-22),
  // but for the contract and the scans kept with it. Its actions are next to the price.
  const formed = !!tu.price && !!payment?.issue;
  const showsInvoiceBlock = !formed || !!hasContract || !!payment?.invoiceScan;

  return (
    // The invoice, the payment and the act one under the other (2026-12-11), each with its own
    // buttons; the act only once paid (the server's rule too).
    <DocumentFrame title="Оплата за технічні умови" hideTitle>
      {price}
      {!showsInvoice ? (
        !tu.price && (
          <div className={styles.frameEmpty}>
            {protocol.isPending ? null : manage && priceFirst ? (
              <Button onClick={() => setDialog('price')}>Вартість ТУ</Button>
            ) : (
              <p className={styles.muted}>{noPrice}</p>
            )}
          </div>
        )
      ) : payment ? (
        <div className={clsx(frameStyles.blocks, !showsInvoiceBlock && frameStyles.blocksTwo)}>
          {showsInvoiceBlock &&
            block(
              'Рахунок',
              <>
                <DataList labels="fixed">
                  <DataRow label="Рахунок">
                    № {payment.invoiceNumber} від {formatCalendarDate(payment.invoiceDate)}
                  </DataRow>
                  {hasContract && (
                    <DataRow label="Договір">
                      {payment.contractNumber !== null && payment.contractDate
                        ? `№ ${payment.contractNumber} від ${formatCalendarDate(payment.contractDate)}`
                        : '—'}
                    </DataRow>
                  )}
                  <DataRow label="Сума">{formatHryvnias(payment.amount)}</DataRow>
                </DataList>
                {/* With a price by the protocol the bill is made next to it (2026-12-22). */}
                {!tu.price && payment.issueOutdated && (
                  <p className={frameStyles.warning}>
                    Дані змінились після формування рахунку
                    {entersInvoice ? ': сформуйте його заново' : ''}
                  </p>
                )}
              </>,
              [
                fileButton('invoice', 'Переглянути скан рахунку'),
                fileButton('contractDocument', 'Завантажити договір (DOCX)'),
                fileButton('contract', 'Переглянути скан договору'),
              ],
              !tu.price && (entersInvoice || deletesInvoice || payment.issue) && (
                <>
                  {(payment.issue || entersInvoice) && (
                    <Button
                      variant="ghost"
                      loading={issue.isPending}
                      onClick={() => void openIssued()}
                    >
                      {toForm ? 'Сформувати рахунок' : 'Рахунок PDF'}
                    </Button>
                  )}
                  {entersInvoice && (
                    <IconButton
                      icon="pencil"
                      label="Редагувати рахунок"
                      onClick={() => openPage()}
                    />
                  )}
                  {deletesInvoice && (
                    <IconButton
                      icon="trash"
                      label="Видалити оплату"
                      tone="danger"
                      onClick={() => setDialog('delete')}
                    />
                  )}
                </>
              ),
            )}
          {payment.paidDate || payment.paidAmount !== null || payment.receiptScan
            ? block(
                'Оплата',
                <DataList labels="fixed">
                  <DataRow label="Фактична оплата">
                    {payment.paidAmount !== null ? formatHryvnias(payment.paidAmount) : null}
                  </DataRow>
                  <DataRow label="Дата оплати">{date(payment.paidDate)}</DataRow>
                </DataList>,
                [fileButton('receipt', 'Переглянути скан квитанції')],
                manage && (
                  <IconButton
                    icon="pencil"
                    label="Змінити оплату"
                    onClick={() => setDialog('payment')}
                  />
                ),
              )
            : emptyBlock('Оплата', 'Внести оплату', 'payment', 'Оплату ще не внесено.')}
          {/* An act entered before the payment (older data) is still shown. */}
          {(payment.paidDate || payment.actTransferMonth || payment.actScan) &&
            (payment.actTransferMonth || payment.actScan
              ? block(
                  'Акт',
                  <DataList labels="fixed">
                    <DataRow label="Здача акта">
                      {payment.actTransferMonth ? formatMonth(payment.actTransferMonth) : '—'}
                    </DataRow>
                  </DataList>,
                  [fileButton('act', 'Переглянути скан акта')],
                  manage && (
                    <IconButton
                      icon="pencil"
                      label="Змінити акт"
                      onClick={() => setDialog('act')}
                    />
                  ),
                )
              : emptyBlock('Акт', 'Внести акт', 'act', 'Акт ще не здано.'))}
        </div>
      ) : (
        <div className={styles.frameEmpty}>
          {protocol.isPending && !tu.price ? null : priceFirst && setsPrice ? (
            <Button onClick={() => setDialog('price')}>Вартість ТУ</Button>
          ) : !priceFirst && !tu.price && entersInvoice ? (
            <Button onClick={() => openPage()}>Додати рахунок</Button>
          ) : (
            // With a price the invoice is made by the button next to it (2026-12-22).
            <p className={styles.muted}>{priceFirst ? noPrice : 'Рахунок ще не сформовано.'}</p>
          )}
        </div>
      )}

      {(dialog === 'payment' || dialog === 'act') && (
        <TuPaymentDialog
          applicationId={app.id}
          tu={tu}
          step={dialog}
          onClose={close}
          onSaved={(saved) => {
            close();
            notifySuccess(
              dialog === 'payment'
                ? `Оплату за рахунком № ${saved.invoiceNumber} збережено`
                : `Акт до рахунку № ${saved.invoiceNumber} збережено`,
            );
          }}
        />
      )}
      {dialog === 'price' && (
        <TuPriceDialog
          applicationId={app.id}
          tu={tu}
          onClose={close}
          onSaved={({ price: saved }) => {
            close();
            notifySuccess(`Вартість ТУ: п. ${saved!.code}, ${formatHryvnias(saved!.amount)}`);
          }}
        />
      )}
      {dialog === 'delete' && payment && (
        <ConfirmDialog
          open
          danger
          title={payment.paidDate ? 'Видалити оплату?' : 'Видалити рахунок?'}
          confirmLabel="Видалити"
          loading={remove.isPending}
          onCancel={close}
          onConfirm={confirmDelete}
        >
          <p>
            {payment.paidDate
              ? `Рахунок № ${payment.invoiceNumber}, договір, дату оплати, місяць здачі акта та всі файли оплати буде видалено назавжди. Запис про видалення лишиться в журналі аудиту.`
              : `Рахунок № ${payment.invoiceNumber}, договір і файли до нього буде видалено назавжди. Новий рахунок отримає наступний номер; щоб лишити цей, впишіть його вручну.`}
          </p>
        </ConfirmDialog>
      )}
    </DocumentFrame>
  );
}
