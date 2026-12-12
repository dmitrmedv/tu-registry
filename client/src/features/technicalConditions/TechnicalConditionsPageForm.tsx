import { zodResolver } from '@hookform/resolvers/zod';
import type { ApplicationDto, TechnicalConditionsDto } from '@tu-registry/shared';
import type { ReactNode } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { applicationFormStyles as styles } from '@/features/applications';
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
} from './technicalConditionsForm';
import {
  CommentField,
  ConnectionFields,
  CustomerFields,
  DocumentFields,
} from './TechnicalConditionsFields';

type Props = {
  app: ApplicationDto;
  /** The scan's zone in the third card. */
  scan: ReactNode;
  cancelTo: string;
} & (
  | {
      /** New conditions: the page uploads the chosen scan once they are saved. */
      technicalConditions?: undefined;
      onCreated: (tu: TechnicalConditionsDto) => Promise<void>;
    }
  | {
      technicalConditions: TechnicalConditionsDto;
      /** The scan change chosen in the zone: «Зберегти» applies it after the fields. */
      scanChanged: boolean;
      applyScan: () => Promise<void>;
      /** `fields`: whether the conditions' fields changed, not only their scan. */
      onSaved: (saved: { fields: boolean }) => void;
    }
);

/**
 * New and saved technical conditions on a page like the application's (Figma mock-up of
 * 2026-12-12): three cards — the document, the customer and the address; the connection, who
 * does what and the capacity; the comment, the scan and the buttons.
 */
export function TechnicalConditionsForm(props: Props) {
  const { app, scan, cancelTo, technicalConditions: tu } = props;
  const create = useCreateTechnicalConditions(app.id);
  const update = useUpdateTechnicalConditions(app.id);
  const form = useForm<FormInput, unknown, FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: formDefaults(app, tu),
  });
  const {
    handleSubmit,
    setError,
    formState: { isSubmitting, isDirty },
  } = form;
  const scanChanged = props.technicalConditions ? props.scanChanged : false;

  const onSubmit = handleSubmit(async (values) => {
    if (!props.technicalConditions) {
      let created: TechnicalConditionsDto;
      try {
        created = await create.mutateAsync(values);
      } catch (error) {
        return showServerError(error, setError);
      }
      return props.onCreated(created);
    }
    const input = changedFields(props.technicalConditions, values);
    if (!input && !props.scanChanged) return notifyInfo('Змін немає — зберігати нічого.');
    if (input) {
      try {
        await update.mutateAsync({ id: props.technicalConditions.id, input });
      } catch (error) {
        return showServerError(error, setError);
      }
    }
    try {
      await props.applyScan();
    } catch {
      // The scan zone shows why; the fields, if any, are saved.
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
          <DocumentFields department={app.department} engineerId={tu?.engineer.id} />
          <CustomerFields />
        </fieldset>
        <fieldset className={`${styles.section} ${styles.objectCard}`}>
          <legend className="visually-hidden">Приєднання</legend>
          <ConnectionFields />
        </fieldset>
        <fieldset className={`${styles.section} ${layout.sideCard}`}>
          <legend className="visually-hidden">Коментар і скан</legend>
          <CommentField />
          <div className={styles.registrationScan}>{scan}</div>
          <div className={styles.actions}>
            <LinkButton className={styles.secondary} to={cancelTo}>
              Скасувати
            </LinkButton>
            <Button
              type="submit"
              variant="primary"
              className={styles.submit}
              loading={isSubmitting}
              disabled={tu ? !isDirty && !scanChanged : false}
            >
              {tu ? 'Зберегти' : 'Внести ТУ'}
            </Button>
          </div>
        </fieldset>
      </form>
    </FormProvider>
  );
}
