import { zodResolver } from '@hookform/resolvers/zod';
import { createDesignOrganizationSchema, type DesignOrganizationDto } from '@tu-registry/shared';
import { type FieldPath, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { toApiError } from '@/shared/api/apiError';
import { notifyError } from '@/shared/lib/notify';
import { Button, Dialog, TextField } from '@/shared/ui';
import styles from './designOrganizations.module.scss';
import { useCreateDesignOrganization, useUpdateDesignOrganization } from './queries';

type FormInput = z.input<typeof createDesignOrganizationSchema>;
type FormOutput = z.output<typeof createDesignOrganizationSchema>;
type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

const FORM_ID = 'design-organization-form';

type Props = {
  /** The one to change; a new one when absent. */
  organization?: DesignOrganizationDto;
  onClose: () => void;
  onSaved: (saved: DesignOrganizationDto) => void;
};

/** A design organization of the register (2026-12-12): its name and license date. */
export function DesignOrganizationDialog({ organization, onClose, onSaved }: Props) {
  const create = useCreateDesignOrganization();
  const update = useUpdateDesignOrganization();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(createDesignOrganizationSchema),
    defaultValues: {
      name: organization?.name ?? '',
      licenseValidUntil: organization?.licenseValidUntil ?? '',
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = organization
        ? await update.mutateAsync({ id: organization.id, input: values })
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
      title={organization ? `Редагування: ${organization.name}` : 'Нова проєктна організація'}
      onClose={onClose}
      footer={
        <Button type="submit" form={FORM_ID} variant="primary" loading={isSubmitting}>
          {organization ? 'Зберегти' : 'Додати'}
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} noValidate className={styles.form}>
        <TextField
          label="Назва"
          required
          placeholder="ТОВ «Проєктбуд»"
          error={errors.name?.message}
          {...register('name')}
        />
        <TextField
          label="Строк дії ліцензії"
          type="date"
          required
          hint="Останній день, коли ліцензія чинна"
          error={errors.licenseValidUntil?.message}
          {...register('licenseValidUntil')}
        />
      </form>
    </Dialog>
  );
}
