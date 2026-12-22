import { zodResolver } from '@hookform/resolvers/zod';
import { createSubcontractorSchema, type SubcontractorDto } from '@tu-registry/shared';
import { type FieldPath, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { toApiError } from '@/shared/api/apiError';
import { notifyError } from '@/shared/lib/notify';
import { Button, CheckboxField, Dialog, TextAreaField, TextField } from '@/shared/ui';
import styles from './subcontractors.module.scss';
import { useCreateSubcontractor, useUpdateSubcontractor } from './queries';

type FormInput = z.input<typeof createSubcontractorSchema>;
type FormOutput = z.output<typeof createSubcontractorSchema>;
type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

const FORM_ID = 'subcontractor-form';

type Props = {
  /** The one to change; a new one when absent. */
  subcontractor?: SubcontractorDto;
  onClose: () => void;
  onSaved: (saved: SubcontractorDto) => void;
};

/**
 * A subcontractor of the register (2026-12-01): its details as the subcontract's Word document
 * names them. A subcontract made before keeps the details it was made with.
 */
export function SubcontractorDialog({ subcontractor, onClose, onSaved }: Props) {
  const create = useCreateSubcontractor();
  const update = useUpdateSubcontractor();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(createSubcontractorSchema),
    defaultValues: {
      name: subcontractor?.name ?? '',
      vatPayer: subcontractor?.vatPayer ?? true,
      director: subcontractor?.director ?? '',
      directorGenitive: subcontractor?.directorGenitive ?? '',
      address: subcontractor?.address ?? '',
      iban: subcontractor?.iban ?? '',
      bank: subcontractor?.bank ?? '',
      mfo: subcontractor?.mfo ?? '',
      edrpou: subcontractor?.edrpou ?? '',
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = subcontractor
        ? await update.mutateAsync({ id: subcontractor.id, input: values })
        : await create.mutateAsync(values);
      onSaved(saved);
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
      title={subcontractor ? `Редагування: ${subcontractor.name}` : 'Новий субпідрядник'}
      onClose={onClose}
      footer={
        <Button type="submit" form={FORM_ID} variant="primary" loading={isSubmitting}>
          {subcontractor ? 'Зберегти' : 'Додати'}
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} noValidate className={styles.form}>
        <TextField
          label="Назва"
          required
          placeholder="ТОВ «Аккорд-Строй»"
          className={styles.wide}
          error={errors.name?.message}
          {...register('name')}
        />
        <CheckboxField
          label="Платник ПДВ"
          hint="Ні — у договорі сума «з урахуванням єдиного податку»"
          className={styles.wide}
          {...register('vatPayer')}
        />
        <TextField
          label="Директор"
          required
          placeholder="Хаджиоглов І.Л."
          hint="Під підписом"
          error={errors.director?.message}
          {...register('director')}
        />
        <TextField
          label="Директор у родовому відмінку"
          required
          placeholder="Хаджиоглова І.Л."
          hint="«в особі директора …»"
          error={errors.directorGenitive?.message}
          {...register('directorGenitive')}
        />
        <TextAreaField
          label="Юридична адреса"
          rows={2}
          autoGrow
          className={styles.wide}
          error={errors.address?.message}
          {...register('address')}
        />
        <TextField label="IBAN" error={errors.iban?.message} {...register('iban')} />
        <TextField label="Банк" error={errors.bank?.message} {...register('bank')} />
        <TextField
          label="МФО"
          inputMode="numeric"
          error={errors.mfo?.message}
          {...register('mfo')}
        />
        <TextField
          label="Код ЄДРПОУ"
          inputMode="numeric"
          error={errors.edrpou?.message}
          {...register('edrpou')}
        />
      </form>
    </Dialog>
  );
}
