import {
  type ApplicationDto,
  formatHryvnias,
  formatMonth,
  type TechnicalConditionsDto,
  type TuPaymentScanKind,
} from '@tu-registry/shared';
import clsx from 'clsx';
import { type ReactNode, useState } from 'react';
import { canDeleteDocument, canManageDocuments } from '@/features/applications';
import { useCurrentUser } from '@/features/auth';
import { DocumentFrame, documentStyles as styles } from '@/features/documents';
import { toApiError } from '@/shared/api/apiError';
import { formatCalendarDate } from '@/shared/lib/format';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { downloadFile, openPdf } from '@/shared/lib/pdf';
import { Button, ConfirmDialog, DataList, DataRow, IconButton } from '@/shared/ui';
import frameStyles from './TuPaymentFrame.module.scss';
import { tuPaymentApi } from './api';
import { SCAN_FIELDS } from './scanFields';
import { useDeleteTuPayment } from './queries';
import { TuPaymentDialog, type TuPaymentStep } from './TuPaymentDialog';

const date = (value: string | null) => (value ? formatCalendarDate(value) : null);

type Props = {
  app: ApplicationDto;
  tu: TechnicalConditionsDto;
};

/**
 * «Оплата за технічні умови» next to the valid conditions (agreed 2026-11-19): the invoice,
 * the payment and the act, each its own block with its own actions (2026-12-11); deleted, with
 * all of it, by an admin only.
 */
export function TuPaymentFrame({ app, tu }: Props) {
  const user = useCurrentUser();
  const remove = useDeleteTuPayment(app.id, tu.id);
  const [dialog, setDialog] = useState<'none' | TuPaymentStep | 'delete'>('none');
  const close = () => setDialog('none');
  const payment = tu.payment;
  const manage = canManageDocuments(app, user) && !tu.cancellation;

  const openScan = async (kind: TuPaymentScanKind, name: string) => {
    try {
      const load = () => tuPaymentApi.scanFile(app.id, tu.id, kind);
      // The Word document is downloaded; the scans open in a tab.
      await (kind === 'contractDocument' ? downloadFile(load, name) : openPdf(load, name));
    } catch (error) {
      notifyError(toApiError(error).message);
    }
  };
  const confirmDelete = async () => {
    if (!payment) return;
    try {
      await remove.mutateAsync(payment.version);
      close();
      notifySuccess(`Оплату за рахунком № ${payment.invoiceNumber} видалено`);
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
  const hasContract =
    payment &&
    (payment.contractNumber !== null || payment.contractDocument || payment.contractScan);

  return (
    // The invoice, the payment and the act one under the other (2026-12-11), each with its own
    // buttons; the act only once paid (the server's rule too).
    <DocumentFrame title="Оплата за технічні умови" hideTitle>
      {payment ? (
        <div className={frameStyles.blocks}>
          {block(
            'Рахунок',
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
            </DataList>,
            [
              fileButton('invoice', 'Переглянути скан рахунку'),
              fileButton('contractDocument', 'Завантажити договір (DOCX)'),
              fileButton('contract', 'Переглянути скан договору'),
            ],
            (manage || canDeleteDocument(app, user)) && (
              <>
                {manage && (
                  <IconButton
                    icon="pencil"
                    label="Редагувати рахунок"
                    onClick={() => setDialog('invoice')}
                  />
                )}
                {canDeleteDocument(app, user) && (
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
          {manage ? (
            <Button onClick={() => setDialog('invoice')}>Додати рахунок</Button>
          ) : (
            <p className={styles.muted}>Рахунок ще не внесено.</p>
          )}
        </div>
      )}

      {(dialog === 'invoice' || dialog === 'payment' || dialog === 'act') && (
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
                : dialog === 'act'
                  ? `Акт до рахунку № ${saved.invoiceNumber} збережено`
                  : `Рахунок № ${saved.invoiceNumber} збережено`,
            );
          }}
        />
      )}
      {dialog === 'delete' && payment && (
        <ConfirmDialog
          open
          danger
          title="Видалити оплату?"
          confirmLabel="Видалити"
          loading={remove.isPending}
          onCancel={close}
          onConfirm={confirmDelete}
        >
          <p>
            Рахунок № {payment.invoiceNumber}, договір, дату оплати, місяць здачі акта та всі файли
            оплати буде видалено назавжди. Запис про видалення лишиться в журналі аудиту.
          </p>
        </ConfirmDialog>
      )}
    </DocumentFrame>
  );
}
