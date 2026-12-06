import { zodResolver } from '@hookform/resolvers/zod';
import {
  createInstallationOrganizationSchema,
  type InstallationOrganizationDto,
} from '@tu-registry/shared';
import { type FieldPath, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { toApiError } from '@/shared/api/apiError';
import { notifyError } from '@/shared/lib/notify';
import { Button, Dialog, TextField } from '@/shared/ui';
import { useCreateOrganization, useUpdateOrganization } from './queries';

type FormInput = z.input<typeof createInstallationOrganizationSchema>;
type FormOutput = z.output<typeof createInstallationOrganizationSchema>;
type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

const FORM_ID = 'installation-organization-form';

type Props = {
  /** The one to change; a new one when absent. */
  organization?: InstallationOrganizationDto;
  onClose: () => void;
  onSaved: (saved: InstallationOrganizationDto) => void;
};

/** An installation organization of Odesagaz: «Служба врізок та підключень» (СВП) (2026-12-02). */
export function OrganizationDialog({ organization, onClose, onSaved }: Props) {
  const create = useCreateOrganization();
  const update = useUpdateOrganization();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(createInstallationOrganizationSchema),
    defaultValues: { name: organization?.name ?? '', shortName: organization?.shortName ?? '' },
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
      title={organization ? `Редагування: ${organization.shortName}` : 'Нова монтажна організація'}
      onClose={onClose}
      footer={
        <Button type="submit" form={FORM_ID} variant="primary" loading={isSubmitting}>
          {organization ? 'Зберегти' : 'Додати'}
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} noValidate>
        <TextField
          label="Назва"
          required
          placeholder="Служба врізок та підключень"
          error={errors.name?.message}
          {...register('name')}
        />
        <TextField
          label="Скорочена назва"
          required
          placeholder="СВП"
          error={errors.shortName?.message}
          {...register('shortName')}
        />
      </form>
    </Dialog>
  );
}
