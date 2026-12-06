import { zodResolver } from '@hookform/resolvers/zod';
import {
  createSupervisorSchema,
  type InstallationOrganizationDto,
  type SupervisorDto,
} from '@tu-registry/shared';
import { type FieldPath, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { toApiError } from '@/shared/api/apiError';
import { notifyError } from '@/shared/lib/notify';
import { Button, Dialog, TextField } from '@/shared/ui';
import { useCreateSupervisor, useUpdateSupervisor } from './queries';

type FormInput = z.input<typeof createSupervisorSchema>;
type FormOutput = z.output<typeof createSupervisorSchema>;
type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

const FORM_ID = 'supervisor-form';

type Props = {
  /** Whose person it is. */
  organization: InstallationOrganizationDto;
  /** The one to change; a new one when absent. */
  supervisor?: SupervisorDto;
  onClose: () => void;
  onSaved: (saved: SupervisorDto) => void;
};

/** A person of an installation organization, responsible for the works (2026-12-02). */
export function SupervisorDialog({ organization, supervisor, onClose, onSaved }: Props) {
  const create = useCreateSupervisor();
  const update = useUpdateSupervisor();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(createSupervisorSchema),
    defaultValues: { organizationId: organization.id, fullName: supervisor?.fullName ?? '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = supervisor
        ? await update.mutateAsync({ id: supervisor.id, input: { fullName: values.fullName } })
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
      title={
        supervisor
          ? `Редагування: ${supervisor.fullName}`
          : `Нова відповідальна особа: ${organization.shortName}`
      }
      onClose={onClose}
      footer={
        <Button type="submit" form={FORM_ID} variant="primary" loading={isSubmitting}>
          {supervisor ? 'Зберегти' : 'Додати'}
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} noValidate>
        <TextField
          label="ПІБ"
          required
          placeholder="Тімофєєв С.О."
          error={errors.fullName?.message}
          {...register('fullName')}
        />
      </form>
    </Dialog>
  );
}
