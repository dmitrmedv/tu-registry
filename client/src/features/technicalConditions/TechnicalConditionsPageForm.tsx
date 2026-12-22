import { zodResolver } from '@hookform/resolvers/zod';
import type { ApplicationDto, TechnicalConditionsDto } from '@tu-registry/shared';
import { type ReactNode, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { applicationFormStyles as styles } from '@/features/applications';
import { OverdueNotice, useOverdueBlocked, useOverdueDue } from '@/features/processing';
import { toApiError } from '@/shared/api/apiError';
import { notifyInfo } from '@/shared/lib/notify';
import { Button, LinkButton } from '@/shared/ui';
import layout from './TechnicalConditionsForm.module.scss';
import { useCreateTechnicalConditions, useUpdateTechnicalConditions } from './queries';
import {
  changedFields,
  type FormData,
  formDefaults,
  type FormInput,
  formSchema,
  showServerError,
  withoutUnnumberedDate,
} from './technicalConditionsForm';
import {
  ConnectionFields,
  CustomerFields,
  DocumentFields,
  PointFields,
} from './TechnicalConditionsFields';

type Props = {
  app: ApplicationDto;
  /** The Word document's zone (2026-12-19), optional. */
  document: ReactNode;
  cancelTo: string;
} & (
  | {
      /** New conditions: the page uploads the chosen document once they are saved. */
      technicalConditions?: undefined;
      onCreated: (tu: TechnicalConditionsDto) => Promise<void>;
    }
  | {
      technicalConditions: TechnicalConditionsDto;
      /** The document change chosen in the zone: «Зберегти» applies it after the fields. */
      documentChanged: boolean;
      applyDocument: () => Promise<void>;
      /** `fields`: whether the conditions' fields changed, not only their document. */
      onSaved: (saved: { fields: boolean }) => void;
    }
);

/**
 * New and saved technical conditions on a page like the application's (Figma mock-up of
 * 2026-12-12): three cards — the document, the customer and the address; the connection, who
 * does what and the capacity; the points, the Word document and the buttons (no comment or scan
 * since 2026-12-19).
 */
export function TechnicalConditionsForm(props: Props) {
  const { app, document, cancelTo, technicalConditions: tu } = props;
  const create = useCreateTechnicalConditions(app.id);
  const update = useUpdateTechnicalConditions(app.id);
  const form = useForm<FormInput, unknown, FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: formDefaults(app, tu),
  });
  const {
    handleSubmit,
    setError,
    register,
    watch,
    formState: { isSubmitting, isDirty, errors },
  } = form;
  const documentChanged = props.technicalConditions ? props.documentChanged : false;
  // Past the TU's term (2026-12-19): known ahead, or refused by the server; not dated — none.
  const [refusal, setRefusal] = useState<{ date: string; message: string } | null>(null);
  // Judged against the term only once numbered: the default date alone is not sent.
  const preparedDate = watch('tuNumber')
    ? ((watch('preparedDate') as string | null | undefined) ?? '')
    : '';
  const dueDate = useOverdueDue(app, 'tu', preparedDate, tu?.preparedDate ?? undefined);
  const refused = refusal?.date === preparedDate ? refusal.message : null;
  const blocked = useOverdueBlocked(dueDate, refused);
  const failed = (error: unknown, date: string | null | undefined) => {
    const apiError = toApiError(error);
    if (apiError.code === 'DEADLINE_EXPIRED') {
      setRefusal({ date: date ?? '', message: apiError.message });
    } else showServerError(error, setError);
  };

  const onSubmit = handleSubmit(async (entered) => {
    const values = withoutUnnumberedDate(entered);
    if (!props.technicalConditions) {
      let created: TechnicalConditionsDto;
      try {
        // The reason only when asked for (past the term).
        const { overdueReason, ...fields } = values;
        created = await create.mutateAsync(overdueReason ? { ...fields, overdueReason } : fields);
      } catch (error) {
        return failed(error, values.preparedDate);
      }
      return props.onCreated(created);
    }
    const input = changedFields(props.technicalConditions, values);
    if (!input && !props.documentChanged) return notifyInfo('Змін немає — зберігати нічого.');
    if (input) {
      try {
        await update.mutateAsync({ id: props.technicalConditions.id, input });
      } catch (error) {
        return failed(error, values.preparedDate);
      }
    }
    try {
      await props.applyDocument();
    } catch {
      // A notification says why; the fields, if any, are saved.
      return;
    }
    props.onSaved({ fields: input !== null });
  });

  return (
    <FormProvider {...form}>
      <form
        className={`${styles.form} ${styles.applicationForm} ${layout.form}`}
        onSubmit={onSubmit}
        noValidate
      >
        <fieldset className={`${styles.section} ${styles.customerCard}`}>
          <legend className="visually-hidden">Технічні умови, замовник і адреса</legend>
          <DocumentFields
            executor={app.assignment?.engineerName ?? null}
            applicationId={app.id}
            tuId={tu?.id}
          />
          <CustomerFields />
        </fieldset>
        <fieldset className={`${styles.section} ${styles.objectCard}`}>
          <legend className="visually-hidden">Приєднання</legend>
          <ConnectionFields />
        </fieldset>
        <fieldset className={`${styles.section} ${layout.sideCard}`}>
          <legend className="visually-hidden">Точки й документ ТУ</legend>
          <PointFields />
          <div className={styles.registrationScan}>{document}</div>
          <OverdueNotice
            kind="tu"
            dueDate={dueDate}
            refusal={refused}
            reasonError={errors.overdueReason?.message}
            reason={register('overdueReason')}
          />
          <div className={styles.actions}>
            <LinkButton className={styles.secondary} to={cancelTo}>
              Скасувати
            </LinkButton>
            <Button
              type="submit"
              variant="primary"
              className={styles.submit}
              loading={isSubmitting}
              disabled={blocked || (tu ? !isDirty && !documentChanged : false)}
            >
              {tu ? 'Зберегти' : 'Внести ТУ'}
            </Button>
          </div>
        </fieldset>
      </form>
    </FormProvider>
  );
}
