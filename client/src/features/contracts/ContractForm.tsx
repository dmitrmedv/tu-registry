import { zodResolver } from '@hookform/resolvers/zod';
import {
  type ConnectionType,
  contractFormSchema,
  isNonStandardContract,
  kyivCalendarDate,
  RESPONSIBLE_PARTIES,
  RESPONSIBLE_PARTY_LABELS,
} from '@tu-registry/shared';
import clsx from 'clsx';
import type { ReactNode } from 'react';
import { useForm, type UseFormReturn, type UseFormSetError } from 'react-hook-form';
import { applicationFormStyles as formStyles } from '@/features/applications';
import { useDepartments } from '@/features/departments';
import {
  Button,
  ChoiceField,
  LinkButton,
  SelectField,
  TextAreaField,
  TextField,
} from '@/shared/ui';
import type { FormData, FormInput } from './contractFormValues';
import styles from './ContractForm.module.scss';
import { useDayOff } from '@/features/calendar';

const PARTIES = RESPONSIBLE_PARTIES.map((party) => ({
  value: party,
  label: RESPONSIBLE_PARTY_LABELS[party],
}));

type Props = {
  /** The TU's connection: a non-standard one has a form of its own (2026-12-16). */
  connectionType: ConnectionType;
  defaultValues: FormInput;
  /**
   * The zone of the contract's Word document, beside the department; none for a non-standard
   * contract, whose document is made from the template on saving.
   */
  documentZone?: ReactNode;
  /** The zone of the signed contract's scan, beside the signing date. */
  scanZone: ReactNode;
  submitLabel: string;
  cancelTo: string;
  /**
   * Editing a saved contract: «Зберегти» waits for a change of the fields or of a file
   * (`filesChanged`). A new contract is saved as it comes.
   */
  editing?: { filesChanged: boolean };
  /** A new contract's number follows the department chosen. */
  onDepartmentChange?: (
    department: string,
    form: Pick<UseFormReturn<FormInput>, 'getValues' | 'setValue'>,
  ) => void;
  onSubmit: (values: FormData, setError: UseFormSetError<FormInput>) => Promise<void>;
};

/**
 * The contract (mock-up 2026-11-20): number, date, customer and address with the department
 * and the Word document beside them; under them the signing date and the representative with
 * the scan of the signed contract; then the comment.
 */
export function ContractForm({
  connectionType,
  defaultValues,
  documentZone,
  scanZone,
  submitLabel,
  cancelTo,
  editing,
  onDepartmentChange,
  onSubmit,
}: Props) {
  const { optionsWith } = useDepartments();
  const dayOff = useDayOff();
  const {
    register,
    watch,
    handleSubmit,
    setError,
    setValue,
    getValues,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<FormInput, unknown, FormData>({
    resolver: zodResolver(contractFormSchema(connectionType)),
    defaultValues,
  });
  const today = kyivCalendarDate();
  const department = register('department');
  const departmentField = (
    <SelectField
      label="Управління"
      options={optionsWith(defaultValues.department)}
      error={errors.department?.message}
      {...department}
      onChange={async (event) => {
        await department.onChange(event);
        onDepartmentChange?.(event.target.value, { getValues, setValue });
      }}
    />
  );
  const actions = (
    <div className={formStyles.actions}>
      <LinkButton to={cancelTo}>Скасувати</LinkButton>
      <Button
        type="submit"
        variant="primary"
        loading={isSubmitting}
        disabled={editing && !isDirty && !editing.filesChanged}
      >
        {submitLabel}
      </Button>
    </div>
  );
  const comment = (
    <fieldset className={clsx(formStyles.section, styles.part)}>
      <legend className="visually-hidden">Додатково</legend>
      <TextAreaField
        label="Коментар (необовʼязково)"
        rows={4}
        error={errors.comment?.message}
        {...register('comment')}
      />
    </fieldset>
  );

  if (isNonStandardContract(connectionType)) {
    return (
      <form
        className={clsx(formStyles.form, styles.form)}
        onSubmit={handleSubmit((values) => onSubmit(values, setError))}
        noValidate
      >
        {/* Figma 2026-12-16 (225:284): the parties on the left, the connection on the right. */}
        <div className={styles.columns}>
          <fieldset className={clsx(formStyles.section, styles.part)}>
            <legend className="visually-hidden">Договір</legend>
            <div className={styles.numberRow}>
              <TextField
                label="№ договору"
                autoComplete="off"
                error={errors.contractNumber?.message}
                {...register('contractNumber')}
              />
              <TextField
                label="Дата договору"
                type="date"
                max={today}
                error={errors.contractDate?.message ?? dayOff(watch('contractDate'))}
                {...register('contractDate')}
              />
            </div>
            {departmentField}
            <TextField
              label="Замовник"
              error={errors.customer?.message}
              {...register('customer')}
            />
            <TextField
              label="в особі"
              hint="У родовому відмінку: «Козлової Тетяни Володимирівни»"
              error={errors.customerPerson?.message}
              {...register('customerPerson')}
            />
            <TextField
              label="підстава для підписання"
              hint="Після «що діє на підставі»: «права власності»"
              error={errors.customerBasis?.message}
              {...register('customerBasis')}
            />
            <TextAreaField
              label="Адреса"
              rows={3}
              autoGrow
              error={errors.address?.message}
              {...register('address')}
            />
          </fieldset>

          <fieldset className={clsx(formStyles.section, styles.part)}>
            <legend className="visually-hidden">Приєднання</legend>
            <TextAreaField
              label="Місце забезпечення потужності"
              hint="Після «…встановлюється на»"
              rows={3}
              error={errors.capacityLocation?.message}
              {...register('capacityLocation')}
            />
            <TextAreaField
              label="Точка приєднання обʼєкта"
              hint="Після «…встановлюється на»"
              rows={3}
              error={errors.connectionLocation?.message}
              {...register('connectionLocation')}
            />
            <TextAreaField
              label="Прогнозована точка вимірювання"
              hint="Пропускна здатність допишеться з ТУ"
              rows={3}
              error={errors.meteringLocation?.message}
              {...register('meteringLocation')}
            />
            <ChoiceField
              className={styles.parties}
              legend="Розробник проєкту"
              options={PARTIES}
              error={errors.projectDeveloper?.message}
              {...register('projectDeveloper')}
            />
            <ChoiceField
              className={styles.parties}
              legend="Облаштування ВОГ"
              options={PARTIES}
              error={errors.meterInstaller?.message}
              {...register('meterInstaller')}
            />
          </fieldset>
        </div>

        <fieldset className={clsx(formStyles.section, styles.part)}>
          <legend className="visually-hidden">Укладання договору</legend>
          <div className={styles.block}>
            <div className={styles.fields}>
              <TextField
                label="Дата укладання договору"
                type="date"
                max={today}
                error={errors.signedDate?.message ?? dayOff(watch('signedDate'))}
                {...register('signedDate')}
              />
            </div>
            <div className={styles.side}>{scanZone}</div>
          </div>
        </fieldset>

        {comment}
        {actions}
      </form>
    );
  }

  return (
    <form
      className={clsx(formStyles.form, styles.form)}
      onSubmit={handleSubmit((values) => onSubmit(values, setError))}
      noValidate
    >
      <fieldset className={clsx(formStyles.section, styles.part)}>
        <legend className="visually-hidden">Договір</legend>
        <div className={styles.block}>
          <div className={styles.fields}>
            <TextField
              label="№ договору"
              autoComplete="off"
              error={errors.contractNumber?.message}
              {...register('contractNumber')}
            />
            <TextField
              label="Дата договору"
              type="date"
              max={today}
              error={errors.contractDate?.message ?? dayOff(watch('contractDate'))}
              {...register('contractDate')}
            />
            <TextField
              className={styles.wide}
              label="Замовник"
              error={errors.customer?.message}
              {...register('customer')}
            />
            <TextAreaField
              className={styles.wide}
              label="Адреса обʼєкта"
              rows={2}
              autoGrow
              error={errors.address?.message}
              {...register('address')}
            />
          </div>
          <div className={styles.side}>
            {departmentField}
            {documentZone}
          </div>
        </div>
      </fieldset>

      <fieldset className={clsx(formStyles.section, styles.part)}>
        <legend className="visually-hidden">Укладання договору</legend>
        <div className={styles.block}>
          <div className={styles.fields}>
            <TextField
              label="Дата укладання договору"
              type="date"
              max={today}
              error={errors.signedDate?.message ?? dayOff(watch('signedDate'))}
              {...register('signedDate')}
            />
            <TextField
              className={styles.wide}
              label="Представник замовника"
              hint="Якщо договір підписує представник за довіреністю"
              error={errors.representative?.message}
              {...register('representative')}
            />
          </div>
          <div className={styles.side}>{scanZone}</div>
        </div>
      </fieldset>

      {comment}
      {actions}
    </form>
  );
}
