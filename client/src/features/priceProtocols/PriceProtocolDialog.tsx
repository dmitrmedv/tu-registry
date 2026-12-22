import { zodResolver } from '@hookform/resolvers/zod';
import { type PriceProtocolDto, savePriceProtocolSchema } from '@tu-registry/shared';
import type { FocusEvent } from 'react';
import { type FieldPath, useFieldArray, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { toApiError } from '@/shared/api/apiError';
import { formatAmountInput, formatCalendarDate, tidyAmount } from '@/shared/lib/format';
import { notifyError } from '@/shared/lib/notify';
import { Button, Dialog, Icon, IconButton, TextAreaField, TextField } from '@/shared/ui';
import styles from './priceProtocols.module.scss';
import { useSavePriceProtocol } from './queries';

type FormInput = z.input<typeof savePriceProtocolSchema>;
type FormOutput = z.output<typeof savePriceProtocolSchema>;
type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

const FORM_ID = 'price-protocol-form';

type Props = {
  /** The one to change; without it a new one. */
  protocol?: PriceProtocolDto;
  /** A new one starts as a copy of it: a recount keeps the number and the services. */
  basis?: PriceProtocolDto;
  onClose: () => void;
  onSaved: (saved: PriceProtocolDto) => void;
};

/**
 * A price protocol (2026-12-21): its number, approval date and services with prices (with VAT).
 * A recount is a new protocol with its own date, made from the latest one.
 */
export function PriceProtocolDialog({ protocol, basis, onClose, onSaved }: Props) {
  const save = useSavePriceProtocol();
  const source = protocol ?? basis;
  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(savePriceProtocolSchema),
    defaultValues: {
      version: protocol?.version,
      number: source?.number ?? '',
      approvedDate: protocol?.approvedDate ?? '',
      items: source?.items.map((item) => ({
        // A copy's rows are new rows.
        ...(protocol && { id: item.id }),
        code: item.code,
        name: item.name,
        price: formatAmountInput(item.price),
      })) ?? [{ code: '', name: '', price: '' }],
    },
  });
  const items = useFieldArray({ control, name: 'items' });
  const itemsError = errors.items?.root?.message ?? errors.items?.message;

  const onSubmit = handleSubmit(async (values) => {
    try {
      onSaved(await save.mutateAsync({ id: protocol?.id, input: values }));
    } catch (error) {
      const apiError = toApiError(error);
      const fieldErrors = (apiError.details as ServerErrorDetails | undefined)?.fieldErrors ?? {};
      const fields = Object.entries(fieldErrors);
      for (const [field, messages] of fields) {
        if (messages?.[0]) setError(field as FieldPath<FormInput>, { message: messages[0] });
      }
      if (fields.length === 0) notifyError(apiError.message);
    }
  });

  return (
    <Dialog
      busy={isSubmitting}
      open
      size="xl"
      title={
        protocol
          ? `Протокол цін № ${protocol.number} від ${formatCalendarDate(protocol.approvedDate)}`
          : 'Новий протокол цін'
      }
      onClose={onClose}
      footer={
        <Button type="submit" form={FORM_ID} variant="primary" loading={isSubmitting}>
          {protocol ? 'Зберегти' : 'Додати'}
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} noValidate className={styles.form}>
        <div className={styles.head}>
          <TextField
            label="Номер протоколу"
            required
            autoComplete="off"
            error={errors.number?.message}
            {...register('number')}
          />
          <TextField
            label="Дата затвердження"
            type="date"
            required
            hint="Діє з цієї дати до затвердження наступного"
            error={errors.approvedDate?.message}
            {...register('approvedDate')}
          />
        </div>
        <section aria-label="Видача технічних умов" className={styles.items}>
          <h3 className={styles.itemsTitle}>Видача технічних умов</h3>
          {items.fields.map((field, index) => (
            <div key={field.id} className={styles.item}>
              <TextField
                label="№"
                autoComplete="off"
                placeholder="1.1"
                error={errors.items?.[index]?.code?.message}
                {...register(`items.${index}.code`)}
              />
              <TextAreaField
                label={`Найменування послуги ${index + 1}`}
                rows={2}
                autoGrow
                error={errors.items?.[index]?.name?.message}
                {...register(`items.${index}.name`)}
              />
              <TextField
                label="Ціна з ПДВ, грн"
                amount
                inputMode="decimal"
                autoComplete="off"
                placeholder="1 234,56"
                error={errors.items?.[index]?.price?.message}
                {...register(`items.${index}.price`, {
                  onBlur: (event: FocusEvent<HTMLInputElement>) =>
                    setValue(`items.${index}.price`, tidyAmount(event.target.value)),
                })}
              />
              <IconButton
                icon="trash"
                label={`Прибрати послугу ${index + 1}`}
                tone="danger"
                disabled={isSubmitting}
                onClick={() => items.remove(index)}
              />
            </div>
          ))}
          <div>
            <Button
              size="sm"
              disabled={isSubmitting}
              onClick={() => items.append({ code: '', name: '', price: '' })}
            >
              <Icon name="plus" />
              Додати послугу
            </Button>
          </div>
          {itemsError && (
            <p role="alert" className={styles.error}>
              {itemsError}
            </p>
          )}
        </section>
      </form>
    </Dialog>
  );
}
