import { zodResolver } from '@hookform/resolvers/zod';
import {
  type ApplicationDto,
  type InvoiceDto,
  type SaveStandardInvoiceData,
  type SaveStandardInvoiceInput,
  saveStandardInvoiceSchema,
} from '@tu-registry/shared';
import { type FocusEvent, useRef, useState } from 'react';
import { type FieldPath, useForm } from 'react-hook-form';
import { ScanPanel, useScanChange } from '@/features/applications';
import { toApiError } from '@/shared/api/apiError';
import { formatAmountInput, tidyAmount } from '@/shared/lib/format';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { openPdf } from '@/shared/lib/pdf';
import { Button, Dialog, TextAreaField, TextField } from '@/shared/ui';
import { invoicesApi } from './api';
import styles from './InvoiceDialog.module.scss';
import { invoiceName } from './invoiceSections';
import { useRemoveInvoiceFile, useSaveStandardInvoice, useUploadInvoiceFile } from './queries';

const FORM_ID = 'standard-invoice-form';
/** The regulator's calculator of a standard connection's cost (named by the user, 2026-11-29). */
const NERC_CALCULATOR = 'https://www.nerc.gov.ua/calculator-gas';

type Props = {
  app: ApplicationDto;
  /** The calculation to change; a new one when absent. */
  invoice?: InvoiceDto;
  /** The valid TU's gas flow: the calculator gives the cost from it. */
  gasFlow: number | null;
  onClose: () => void;
  onSaved: (saved: InvoiceDto) => void;
};

/**
 * A standard connection's «Розрахунок» (agreed 2026-12-01): the cost of the connection from the
 * regulator's calculation — one sum, with VAT; no number or date, the moment it is entered is
 * kept. Beside it the scan of the certificate of the cost. The scan changes on «Зберегти», after the fields; if it fails,
 * the calculation is already saved.
 */
export function StandardInvoiceDialog({ app, invoice: initial, gasFlow, onClose, onSaved }: Props) {
  const [invoice, setInvoice] = useState(initial);
  // The scan goes to the calculation just saved: its id is known only after the fields are.
  const idRef = useRef(initial?.id);
  const save = useSaveStandardInvoice(app.id);
  const upload = useUploadInvoiceFile(app.id);
  const removeFile = useRemoveInvoiceFile(app.id);
  const certificate = useScanChange({
    upload: (file, onProgress) =>
      upload.mutateAsync({ id: idRef.current!, kind: 'basis', file, onProgress }),
    remove: () => removeFile.mutateAsync({ id: idRef.current!, kind: 'basis' }),
  });
  const {
    register,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<SaveStandardInvoiceInput, unknown, SaveStandardInvoiceData>({
    resolver: zodResolver(saveStandardInvoiceSchema),
    defaultValues: {
      comment: initial?.comment ?? '',
      amount: initial ? formatAmountInput(initial.totals.total) : '',
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    let saved: InvoiceDto;
    try {
      saved = await save.mutateAsync({
        id: invoice?.id,
        input: invoice ? { ...values, version: invoice.version } : values,
      });
    } catch (error) {
      const apiError = toApiError(error);
      const fieldErrors =
        (apiError.details as { fieldErrors?: Record<string, string[] | undefined> } | undefined)
          ?.fieldErrors ?? {};
      const fields = Object.entries(fieldErrors);
      for (const [field, messages] of fields) {
        if (messages?.[0]) {
          setError(field as FieldPath<SaveStandardInvoiceInput>, { message: messages[0] });
        }
      }
      if (fields.length === 0) notifyError(apiError.message);
      return;
    }
    // From here on the dialog changes this calculation, whatever happens to the scan.
    idRef.current = saved.id;
    setInvoice(saved);
    try {
      await certificate.apply();
    } catch {
      // The calculation stands, the scan does not: the reason is in a notification already.
      if (!invoice) notifySuccess(`Розрахунок ${invoiceName(saved)} збережено`);
      return;
    }
    onSaved(saved);
  });

  return (
    <Dialog
      busy={isSubmitting}
      open
      size="xl"
      title={invoice ? `Розрахунок ${invoiceName(invoice)}` : 'Розрахунок стандартного приєднання'}
      onClose={onClose}
      footer={
        <Button type="submit" form={FORM_ID} variant="primary" loading={isSubmitting}>
          {invoice ? 'Зберегти' : 'Додати'}
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} noValidate className={styles.layout}>
        <div className={styles.main}>
          <TextField
            label="Вартість приєднання з ПДВ, грн"
            amount
            required
            inputMode="decimal"
            autoComplete="off"
            placeholder="1 234,56"
            hint={`За розрахунком НКРЕКП. Витрати газу за ТУ: ${
              gasFlow === null ? 'не вказано' : `${String(gasFlow).replace('.', ',')} м³/год`
            }.`}
            error={errors.amount?.message}
            {...register('amount', {
              onBlur: (event: FocusEvent<HTMLInputElement>) =>
                setValue('amount', tidyAmount(event.target.value)),
            })}
          />
          <p className={styles.calculator}>
            <a href={NERC_CALCULATOR} target="_blank" rel="noreferrer">
              Калькулятор вартості приєднання НКРЕКП
            </a>
          </p>
          <TextAreaField
            label="Коментар (необовʼязково)"
            rows={3}
            error={errors.comment?.message}
            {...register('comment')}
          />
        </div>
        <div className={styles.files}>
          <ScanPanel
            title="Скан довідки про вартість"
            scan={invoice?.basis ?? null}
            scanChange={certificate}
            onView={() =>
              openPdf(
                () => invoicesApi.file(app.id, invoice!.id, 'basis'),
                invoice?.basis?.name ?? 'довідка.pdf',
              )
            }
            disabled={isSubmitting}
          />
        </div>
      </form>
    </Dialog>
  );
}
