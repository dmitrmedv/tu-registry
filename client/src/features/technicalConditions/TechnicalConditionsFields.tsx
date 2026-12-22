import {
  CONNECTION_POINTS,
  type ConnectionType,
  connectionDetailsRequired,
  GAS_PRESSURES,
  kyivCalendarDate,
  RESPONSIBLE_PARTIES,
} from '@tu-registry/shared';
import type { CSSProperties } from 'react';
import { useFormContext } from 'react-hook-form';
import { applicationFormStyles as styles } from '@/features/applications';
import {
  CONNECTION_POINT_LABELS,
  GAS_PRESSURE_LABELS,
  RESPONSIBLE_PARTY_LABELS,
} from '@/shared/lib/labels';
import { toApiError } from '@/shared/api/apiError';
import { notifyError } from '@/shared/lib/notify';
import { Button, ChoiceField, TextAreaField, TextField } from '@/shared/ui';
import { useNextTechnicalConditionsNumber } from './queries';
import { type FormInput, formSchema } from './technicalConditionsForm';
import { useDayOff } from '@/features/calendar';
import layout from './TechnicalConditionsForm.module.scss';

const options = <Code extends string>(codes: readonly Code[], labels: Record<Code, string>) =>
  codes.map((code) => ({ value: code, label: labels[code] }));

/** As in the mock-up of 2026-12-12: the common types first, the long one on its own line. */
const CONNECTION_TYPE_ORDER: readonly ConnectionType[] = [
  'NON_STANDARD',
  'STANDARD',
  'RECONSTRUCTION',
  'NON_STANDARD_CAPACITY',
];

/** The types as the mock-up of 2026-12-16 (211:1937) names them on the buttons. */
const SHORT_TYPE_LABELS: Record<ConnectionType, string> = {
  NON_STANDARD: 'Нестандарт',
  STANDARD: 'Стандарт',
  RECONSTRUCTION: 'Реконструкція',
  NON_STANDARD_CAPACITY: 'Нестандартне (збільшення потужності)',
};

/** «Надземний», «Підземний»: the legend says it is the pipeline, as in the mock-up. */
const SHORT_POINT_LABELS = Object.fromEntries(
  CONNECTION_POINTS.map((point) => [
    point,
    CONNECTION_POINT_LABELS[point].replace(/ газопровід$/, ''),
  ]),
) as typeof CONNECTION_POINT_LABELS;

/** Up to three segments in a row; the rest wrap, a lone last one across the whole row. */
const columns = (count: number) => ({ '--choices': Math.min(count, 3) }) as CSSProperties;

type DocumentFieldsProps = {
  executor: string | null;
  applicationId: string;
  /** The set being edited: its own number is free to it. */
  tuId?: string;
};

/**
 * Number and date: the document itself, side by side, then «Реєстрація ТУ» (2026-12-19). No
 * engineer to choose: the conditions are written to the application's executor, named here.
 */
export function DocumentFields({ executor, applicationId, tuId }: DocumentFieldsProps) {
  const dayOff = useDayOff();
  const {
    register,
    watch,
    getValues,
    setValue,
    formState: { errors },
  } = useFormContext<FormInput>();
  const next = useNextTechnicalConditionsNumber(applicationId);
  // Every required field filled: the form's own rules, the number and date aside; not once
  // both are there (2026-12-19).
  const registered = !!watch('tuNumber') && !!watch('preparedDate');
  const ready =
    executor !== null &&
    !registered &&
    formSchema.safeParse({ ...watch(), tuNumber: null, preparedDate: null, overdueReason: '' })
      .success;
  // The smallest free number in the date's year (today's, if none); both may be typed instead.
  const registerTu = async () => {
    const date = (getValues('preparedDate') as string | null | undefined) || kyivCalendarDate();
    try {
      const tuNumber = await next.mutateAsync({ date, tuId });
      const options = { shouldDirty: true, shouldValidate: true };
      setValue('preparedDate', date, options);
      setValue('tuNumber', tuNumber, options);
    } catch (error) {
      notifyError(toApiError(error).message);
    }
  };
  return (
    <>
      <div className={layout.documentRow}>
        {/* Given once agreed (2026-12-19): optional, so no * on them; the date is today's by
            default, sent only with a number. */}
        <TextField
          label="Номер ТУ"
          autoComplete="off"
          error={errors.tuNumber?.message}
          {...register('tuNumber')}
        />
        <TextField
          label="Дата ТУ"
          type="date"
          max={kyivCalendarDate()}
          error={
            errors.preparedDate?.message ??
            dayOff((watch('preparedDate') as string | null | undefined) ?? '')
          }
          {...register('preparedDate')}
        />
        <div className={layout.registerTu}>
          <span className={layout.labelSpace} aria-hidden="true">
            &nbsp;
          </span>
          <Button variant="primary" disabled={!ready} loading={next.isPending} onClick={registerTu}>
            Реєстрація ТУ
          </Button>
        </div>
      </div>
      {executor === null && (
        <p className={layout.noExecutor} role="alert">
          Виконавця заяви не призначено: ТУ записуються на виконавця, тож спершу призначте його в
          картці заяви.
        </p>
      )}
    </>
  );
}

/**
 * Customer, the object's name and purpose and its location as written in the conditions (the
 * application's customer and address by default; Figma 2026-12-16).
 */
export function CustomerFields() {
  const {
    register,
    formState: { errors },
  } = useFormContext<FormInput>();
  return (
    <>
      {/* As the name (2026-12-19): a long customer wraps. */}
      <TextAreaField
        label="Замовник за ТУ"
        aria-required
        rows={3}
        autoGrow
        autoComplete="off"
        className={styles.address}
        error={errors.customer?.message}
        {...register('customer')}
      />
      <TextAreaField
        label="Назва"
        aria-required
        rows={3}
        autoGrow
        autoComplete="off"
        className={styles.address}
        error={errors.objectName?.message}
        {...register('objectName')}
      />
      <TextAreaField
        label="Функціональне призначення"
        aria-required
        rows={3}
        autoGrow
        autoComplete="off"
        className={styles.address}
        error={errors.functionalPurpose?.message}
        {...register('functionalPurpose')}
      />
      <TextAreaField
        label="Адреса"
        aria-required
        rows={3}
        autoGrow
        autoComplete="off"
        className={styles.address}
        error={errors.address?.message}
        {...register('address')}
      />
    </>
  );
}

/**
 * Required fields carry a red * (the application form's styles, `aria-required`); for a
 * reconstruction capacity, pressure and point may stay empty (2026-11-26), so theirs goes
 * (2026-12-19, was «(необовʼязково)» in the label); a second click clears a chosen segment.
 */

/**
 * The connection's type, pressure and point, who does what, the capacity: the
 * middle card, choices as segments like the application's.
 */
export function ConnectionFields() {
  const {
    register,
    watch,
    formState: { errors },
  } = useFormContext<FormInput>();
  const type = watch('connectionType');
  const required = !type || connectionDetailsRequired(type);
  const types = options(CONNECTION_TYPE_ORDER, SHORT_TYPE_LABELS);
  const pressures = options(GAS_PRESSURES, GAS_PRESSURE_LABELS);
  const points = options(CONNECTION_POINTS, SHORT_POINT_LABELS);
  const parties = options(RESPONSIBLE_PARTIES, RESPONSIBLE_PARTY_LABELS);
  return (
    <div className={styles.choices}>
      <div style={columns(types.length)}>
        <ChoiceField
          legend="Тип приєднання"
          aria-required
          options={types}
          error={errors.connectionType?.message}
          {...register('connectionType')}
        />
      </div>
      <div style={columns(pressures.length)}>
        <ChoiceField
          legend="Тиск газу"
          aria-required={required}
          options={pressures}
          error={errors.gasPressure?.message}
          {...register('gasPressure')}
        />
      </div>
      <div style={columns(points.length)}>
        <ChoiceField
          legend="Точка приєднання"
          aria-required={required}
          options={points}
          error={errors.connectionPoint?.message}
          {...register('connectionPoint')}
        />
      </div>
      <ChoiceField
        legend="Розробник проєкту"
        options={parties}
        error={errors.projectDeveloper?.message}
        {...register('projectDeveloper')}
      />
      <ChoiceField
        legend="Облаштування ВОГ"
        options={parties}
        error={errors.meterInstaller?.message}
        {...register('meterInstaller')}
      />
      <TextField
        label="Q, м³/год"
        aria-required={required}
        className={layout.capacity}
        inputMode="decimal"
        autoComplete="off"
        placeholder="напр. 2,5"
        error={errors.gasFlow?.message}
        {...register('gasFlow')}
      />
    </div>
  );
}

/**
 * Where the capacity is provided, the object's connection point and the forecast metering point
 * (2026-12-19): in the third card, written like the name.
 */
export function PointFields() {
  const {
    register,
    formState: { errors },
  } = useFormContext<FormInput>();
  const field = (
    name: 'capacityLocation' | 'objectConnectionPoint' | 'meteringPoint',
    label: string,
  ) => (
    <TextAreaField
      label={label}
      aria-required
      rows={3}
      autoGrow
      autoComplete="off"
      className={styles.address}
      error={errors[name]?.message}
      {...register(name)}
    />
  );
  return (
    <>
      {field('capacityLocation', 'Місце забезпечення потужності')}
      {field('objectConnectionPoint', 'Точка приєднання обʼєкта')}
      {field('meteringPoint', 'Прогнозована точка вимірювання')}
    </>
  );
}
