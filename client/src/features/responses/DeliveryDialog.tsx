import { type ApplicationDto, kyivCalendarDate, type ResponseDto } from '@tu-registry/shared';
import { type FieldPath, useForm } from 'react-hook-form';
import { documentStyles as styles } from '@/features/documents';
import { toApiError } from '@/shared/api/apiError';
import { notifyError } from '@/shared/lib/notify';
import { Button, Dialog, SelectField, TextField } from '@/shared/ui';
import { useUpdateResponse } from './queries';

type Values = {
  emailSentAt: string;
  emailSentTo: string;
  handedOverAt: string;
  documentsReceivedAt: string;
};
type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

const FORM_ID = 'response-delivery-form';

type Props = {
  app: ApplicationDto;
  response: ResponseDto;
  onClose: () => void;
  onSaved: (response: ResponseDto) => void;
};

/**
 * «Статус відповіді» (2026-12-11): how the response reached the customer — sent by email to one
 * of the application's addresses, received in person, or both — and when the missing documents
 * came; each a date, an emptied date takes its mark away. Marked by hand: the letter itself goes
 * from the user's own mail for now.
 */
export function DeliveryDialog({ app, response, onClose, onSaved }: Props) {
  const update = useUpdateResponse(app.id);
  const addresses = [
    ...new Set([app.email, ...app.extraEmails, response.emailSentTo].filter(Boolean)),
  ] as string[];
  const today = kyivCalendarDate();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    defaultValues: {
      emailSentAt: response.emailSentAt ?? '',
      emailSentTo: response.emailSentTo ?? addresses[0] ?? '',
      handedOverAt: response.handedOverAt ?? '',
      documentsReceivedAt: response.documentsReceivedAt ?? '',
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    const input: Record<string, string | null> = {};
    const emailSentAt = values.emailSentAt || null;
    if (
      emailSentAt !== response.emailSentAt ||
      (emailSentAt && values.emailSentTo !== response.emailSentTo)
    ) {
      input.emailSentAt = emailSentAt;
      if (emailSentAt) input.emailSentTo = values.emailSentTo;
    }
    const handedOverAt = values.handedOverAt || null;
    if (handedOverAt !== response.handedOverAt) input.handedOverAt = handedOverAt;
    const documentsReceivedAt = values.documentsReceivedAt || null;
    if (documentsReceivedAt !== response.documentsReceivedAt) {
      input.documentsReceivedAt = documentsReceivedAt;
    }
    if (Object.keys(input).length === 0) return onSaved(response);
    try {
      onSaved(
        await update.mutateAsync({
          id: response.id,
          input: { version: response.version, ...input },
        }),
      );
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
      title={`Статус відповіді № ${response.outgoingNumber}`}
      onClose={onClose}
      footer={
        <Button type="submit" form={FORM_ID} variant="primary" loading={isSubmitting}>
          Зберегти
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} noValidate className={styles.formContents}>
        {addresses.length > 0 ? (
          <>
            <TextField
              label="Надіслано на email"
              type="date"
              min={response.responseDate}
              max={today}
              hint="Порожня дата — не надсилали"
              error={errors.emailSentAt?.message}
              {...register('emailSentAt')}
            />
            <SelectField
              label="Адреса"
              options={addresses.map((address) => ({ value: address, label: address }))}
              error={errors.emailSentTo?.message}
              {...register('emailSentTo')}
            />
          </>
        ) : (
          <p className={styles.muted}>У заяві немає email: відповідь передається особисто.</p>
        )}
        <TextField
          label="Отримано особисто"
          type="date"
          min={response.responseDate}
          max={today}
          hint="Дата, коли замовник забрав відповідь"
          error={errors.handedOverAt?.message}
          {...register('handedOverAt')}
        />
        <TextField
          label="Документи надійшли"
          type="date"
          min={response.responseDate}
          max={today}
          hint="Коли замовник доніс документи, яких бракувало"
          error={errors.documentsReceivedAt?.message}
          {...register('documentsReceivedAt')}
        />
      </form>
    </Dialog>
  );
}
