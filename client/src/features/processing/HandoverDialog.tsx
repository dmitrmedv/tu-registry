import { type ApplicationDto, type HandoverDto, kyivCalendarDate } from '@tu-registry/shared';
import { type FieldPath, useForm } from 'react-hook-form';
import { documentStyles as styles } from '@/features/documents';
import { toApiError } from '@/shared/api/apiError';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { Button, ChoiceField, Dialog, SelectField, TextField } from '@/shared/ui';
import { useMarkHandover } from './queries';

type Values = { date: string; method: string | null; email: string };
type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

const FORM_ID = 'handover-form';
const METHODS = [
  { value: 'EMAIL', label: 'Надіслано на email' },
  { value: 'IN_PERSON', label: 'Отримано особисто' },
];

type Props = { app: ApplicationDto; handover: HandoverDto; onClose: () => void };

/**
 * «Передано замовнику» (2026-12-27): the registrar marks that the customer has the contract and
 * the invoice for the TU to read. Marked by hand, as a response's status: the letter itself goes
 * from the user's own mail. An emptied date takes the mark away.
 */
export function HandoverDialog({ app, handover, onClose }: Props) {
  const mark = useMarkHandover(app.id);
  const addresses = [
    ...new Set([app.email, ...app.extraEmails, handover.email].filter(Boolean)),
  ] as string[];
  const marked = handover.date !== null;
  const {
    register,
    watch,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    defaultValues: {
      date: handover.date ?? kyivCalendarDate(),
      method: addresses.length === 0 || (marked && !handover.email) ? 'IN_PERSON' : 'EMAIL',
      email: handover.email ?? addresses[0] ?? '',
    },
  });
  const byEmail = watch('method') === 'EMAIL';

  const onSubmit = handleSubmit(async ({ date, method, email }) => {
    if (!date && !marked) return setError('date', { message: 'Вкажіть дату передачі' });
    if (date && !method) return setError('method', { message: 'Оберіть спосіб' });
    try {
      await mark.mutateAsync({
        contractId: handover.contractId,
        input: {
          version: handover.contractVersion,
          handover: date ? { date, email: method === 'EMAIL' ? email : null } : null,
        },
      });
      notifySuccess(date ? 'Передачу замовнику відмічено' : 'Відмітку про передачу прибрано');
      onClose();
    } catch (error) {
      const apiError = toApiError(error);
      const fields = Object.entries(
        (apiError.details as ServerErrorDetails | undefined)?.fieldErrors ?? {},
      );
      for (const [field, messages] of fields) {
        if (messages?.[0]) setError(field as FieldPath<Values>, { message: messages[0] });
      }
      if (fields.length === 0) notifyError(apiError.message);
    }
  });

  return (
    <Dialog
      busy={isSubmitting}
      open
      title="Передано замовнику на ознайомлення"
      onClose={onClose}
      footer={
        <Button type="submit" form={FORM_ID} variant="primary" loading={isSubmitting}>
          Зберегти
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} noValidate className={styles.formContents}>
        <p className={styles.muted}>
          {handover.withInvoice
            ? 'Договір на приєднання і рахунок за ТУ.'
            : 'Договір на приєднання.'}
        </p>
        <TextField
          label="Дата передачі"
          type="date"
          min={handover.earliest}
          max={kyivCalendarDate()}
          hint={marked ? 'Порожня дата прибирає відмітку' : undefined}
          error={errors.date?.message}
          {...register('date')}
        />
        {addresses.length > 0 ? (
          <ChoiceField
            legend="Спосіб"
            options={METHODS}
            error={errors.method?.message}
            {...register('method')}
          />
        ) : (
          <p className={styles.muted}>У заяві немає email: документи передаються особисто.</p>
        )}
        {byEmail && (
          <SelectField
            label="Адреса"
            options={addresses.map((address) => ({ value: address, label: address }))}
            error={errors.email?.message}
            {...register('email')}
          />
        )}
      </form>
    </Dialog>
  );
}
