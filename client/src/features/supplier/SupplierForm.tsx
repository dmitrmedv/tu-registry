import { zodResolver } from '@hookform/resolvers/zod';
import { supplierSchema, type SupplierDto } from '@tu-registry/shared';
import { type FieldPath, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { toApiError } from '@/shared/api/apiError';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { Button, TextAreaField, TextField } from '@/shared/ui';
import { useUpdateSupplier } from './queries';
import styles from './supplier.module.scss';

type FormInput = z.input<typeof supplierSchema>;
type FormOutput = z.output<typeof supplierSchema>;
type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

/**
 * The supplier's details (agreed 2026-12-20): what the bills the registry makes and their QR
 * codes say. A bill already made keeps the details it was made with.
 */
export function SupplierForm({ supplier }: { supplier: SupplierDto }) {
  const update = useUpdateSupplier();
  const details = supplier.details;
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(supplierSchema),
    defaultValues: {
      name: details?.name ?? '',
      iban: details?.iban ?? '',
      bank: details?.bank ?? '',
      edrpou: details?.edrpou ?? '',
      taxNumber: details?.taxNumber ?? '',
      address: details?.address ?? '',
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = await update.mutateAsync({ ...values, version: supplier.version });
      if (saved.details) reset(saved.details);
      notifySuccess('Реквізити збережено');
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
    <form
      onSubmit={onSubmit}
      noValidate
      className={styles.form}
      aria-label="Реквізити постачальника"
    >
      <TextField
        label="Назва отримувача"
        required
        placeholder='АКЦІОНЕРНЕ ТОВАРИСТВО "ОДЕСАГАЗ"'
        hint="Як у банку: її бачить платник після сканування QR-коду"
        className={styles.wide}
        error={errors.name?.message}
        {...register('name')}
      />
      <TextField label="IBAN" required error={errors.iban?.message} {...register('iban')} />
      <TextField label="Банк" required error={errors.bank?.message} {...register('bank')} />
      <TextField
        label="Код ЄДРПОУ"
        required
        inputMode="numeric"
        error={errors.edrpou?.message}
        {...register('edrpou')}
      />
      <TextField
        label="ІПН"
        required
        inputMode="numeric"
        error={errors.taxNumber?.message}
        {...register('taxNumber')}
      />
      <TextAreaField
        label="Юридична адреса"
        required
        rows={2}
        autoGrow
        className={styles.wide}
        error={errors.address?.message}
        {...register('address')}
      />
      <div className={styles.actions}>
        <Button type="submit" variant="primary" loading={isSubmitting} disabled={!isDirty}>
          Зберегти
        </Button>
      </div>
    </form>
  );
}
