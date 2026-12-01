import { zodResolver } from '@hookform/resolvers/zod';
import { createDepartmentSchema, type DepartmentDto, formatRegNumber } from '@tu-registry/shared';
import { type FieldPath, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { toApiError } from '@/shared/api/apiError';
import { Alert, Button, Dialog, TextField } from '@/shared/ui';
import { useCreateDepartment, useUpdateDepartment } from './queries';
import { SignerFields } from './SignerFields';
import { signerInput } from './signerInput';
import styles from './departments.module.scss';
import { notifyError } from '@/shared/lib/notify';

type FormInput = z.input<typeof createDepartmentSchema>;
type FormOutput = z.output<typeof createDepartmentSchema>;
type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

const FORM_ID = 'department-form';

type Props = {
  /** Editing this one; a new department when absent. */
  department?: DepartmentDto;
  /** Offered for a new department: the next free code. */
  suggestedCode: number;
  onClose: () => void;
  onSaved: (department: DepartmentDto) => void;
};

export function DepartmentDialog({ department, suggestedCode, onClose, onSaved }: Props) {
  const create = useCreateDepartment();
  const update = useUpdateDepartment();
  const {
    register,
    handleSubmit,
    setError,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(createDepartmentSchema),
    defaultValues: {
      name: department?.name ?? '',
      code: String(department?.code ?? suggestedCode),
      signer: signerInput(department?.signer),
      subcontractSigner: signerInput(department?.subcontractSigner),
    },
  });
  const code = Number(watch('code'));

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = department
        ? await update.mutateAsync({ id: department.id, input: values })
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
      size="lg"
      title={department ? `Редагування: ${department.name}` : 'Нове управління'}
      onClose={onClose}
      footer={
        <Button type="submit" form={FORM_ID} variant="primary" loading={isSubmitting}>
          {department ? 'Зберегти' : 'Додати'}
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} noValidate className={styles.formContents}>
        <TextField
          label="Назва"
          hint="Без слова «управління»: «Одеське», «Одеське міжрайонне»"
          error={errors.name?.message}
          {...register('name')}
        />
        <TextField
          label="Код"
          inputMode="numeric"
          autoComplete="off"
          hint={
            Number.isInteger(code) && code > 0
              ? `Іде в номер заяви, наприклад ${formatRegNumber(2026, 1, code)}`
              : 'Ціле число, унікальне серед управлінь'
          }
          error={errors.code?.message}
          {...register('code')}
        />
        {/* Copied into each new additional agreement of its contracts (2026-11-27). */}
        <fieldset className={styles.signer}>
          <legend>Підписант додаткових угод</legend>
          <p className={styles.signerNote}>
            Підставляється в кожну нову додаткову угоду договорів управління. Уже внесені угоди
            зберігають підписанта, з яким їх уклали.
          </p>
          <SignerFields register={register} errors={errors.signer} />
        </fieldset>
        {/* Copied into each new subcontract of the department (2026-12-01). */}
        <fieldset className={styles.signer}>
          <legend>Підписант договорів субпідряду</legend>
          <p className={styles.signerNote}>
            Підставляється в кожен новий договір субпідряду управління. Уже внесені договори
            зберігають підписанта, з яким їх уклали.
          </p>
          <SignerFields
            register={register}
            errors={errors.subcontractSigner}
            name="subcontractSigner"
          />
        </fieldset>
        {department && (
          <Alert variant="info">
            Після зміни коду номери всіх заяв цього управління показуватимуться з новим кодом.
          </Alert>
        )}
      </form>
    </Dialog>
  );
}
