import {
  CONNECTION_POINTS,
  CONNECTION_TYPES,
  connectionDetailsRequired,
  type Department,
  GAS_PRESSURES,
  kyivCalendarDate,
} from '@tu-registry/shared';
import { useFormContext } from 'react-hook-form';
import { useEngineerOptions } from '@/features/engineers';
import {
  CONNECTION_POINT_LABELS,
  CONNECTION_TYPE_LABELS,
  GAS_PRESSURE_LABELS,
} from '@/shared/lib/labels';
import {
  ChoiceField,
  LoadFailed,
  SelectField,
  Spinner,
  TextAreaField,
  TextField,
} from '@/shared/ui';
import type { FormInput } from './technicalConditionsForm';
import { useDayOff } from '@/features/calendar';

const options = <Code extends string>(codes: readonly Code[], labels: Record<Code, string>) =>
  codes.map((code) => ({ value: code, label: labels[code] }));

/** Number, date and engineer: the document itself. */
export function DocumentFields({
  department,
  engineerId,
}: {
  department: Department;
  /** Kept on offer even when deactivated since. */
  engineerId?: string;
}) {
  const dayOff = useDayOff();
  const {
    register,
    watch,
    formState: { errors },
  } = useFormContext<FormInput>();
  const { query: engineers, options: engineerOptions } = useEngineerOptions(department, engineerId);
  return (
    <>
      <TextField
        label="Реєстраційний номер ТУ"
        autoComplete="off"
        error={errors.tuNumber?.message}
        {...register('tuNumber')}
      />
      <TextField
        label="Дата підготовки ТУ"
        type="date"
        max={kyivCalendarDate()}
        error={errors.preparedDate?.message ?? dayOff(watch('preparedDate'))}
        {...register('preparedDate')}
      />
      {engineers.isPending ? (
        // An uncontrolled select would otherwise settle on whichever option comes first.
        <Spinner label="Завантаження інженерів…" />
      ) : engineers.isError ? (
        <LoadFailed error={engineers.error} onRetry={() => engineers.refetch()} />
      ) : (
        <SelectField
          label="Інженер, який розробив ТУ"
          options={engineerOptions}
          hint={
            engineerOptions.length === 1
              ? 'В управлінні ще немає інженерів: їх додає адміністратор'
              : undefined
          }
          error={errors.engineer?.message}
          {...register('engineer')}
        />
      )}
    </>
  );
}

/** Customer and address as written in the conditions. */
export function CustomerFields() {
  const {
    register,
    formState: { errors },
  } = useFormContext<FormInput>();
  return (
    <>
      <TextField
        label="Замовник за ТУ"
        autoComplete="off"
        hint="Із заяви; змініть, якщо в ТУ записано інакше"
        error={errors.customer?.message}
        {...register('customer')}
      />
      <TextAreaField
        label="Адреса за ТУ"
        rows={2}
        autoComplete="off"
        hint="Із заяви: населений пункт і адреса"
        error={errors.address?.message}
        {...register('address')}
      />
    </>
  );
}

/** For a reconstruction gas flow, pressure and point may stay empty (2026-11-26). */
const OPTIONAL_HINT = 'Для реконструкції — необовʼязково';
const NOT_GIVEN = { value: '', label: 'Не вказано' };

/** Gas flow, connection type, pressure and connection point. */
export function ConnectionFields() {
  const {
    register,
    watch,
    formState: { errors },
  } = useFormContext<FormInput>();
  const type = watch('connectionType');
  const optional = !!type && !connectionDetailsRequired(type);
  // «Не вказано» clears a choice that may stay empty.
  const choices = <Code extends string>(codes: readonly Code[], labels: Record<Code, string>) =>
    optional ? [NOT_GIVEN, ...options(codes, labels)] : options(codes, labels);
  return (
    <>
      <TextField
        label="Витрати газу, м³/год"
        inputMode="decimal"
        autoComplete="off"
        hint={`Наприклад 2,5; до трьох знаків після коми${optional ? `. ${OPTIONAL_HINT}` : ''}`}
        error={errors.gasFlow?.message}
        {...register('gasFlow')}
      />
      <ChoiceField
        legend="Тип приєднання"
        options={options(CONNECTION_TYPES, CONNECTION_TYPE_LABELS)}
        error={errors.connectionType?.message}
        {...register('connectionType')}
      />
      <ChoiceField
        legend="Тиск газу"
        options={choices(GAS_PRESSURES, GAS_PRESSURE_LABELS)}
        hint={optional ? OPTIONAL_HINT : undefined}
        error={errors.gasPressure?.message}
        {...register('gasPressure')}
      />
      <ChoiceField
        legend="Точка приєднання"
        options={choices(CONNECTION_POINTS, CONNECTION_POINT_LABELS)}
        hint={optional ? OPTIONAL_HINT : undefined}
        error={errors.connectionPoint?.message}
        {...register('connectionPoint')}
      />
    </>
  );
}
