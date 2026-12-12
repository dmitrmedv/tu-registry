import {
  CONNECTION_POINTS,
  type ConnectionType,
  connectionDetailsRequired,
  type Department,
  GAS_PRESSURES,
  kyivCalendarDate,
  RESPONSIBLE_PARTIES,
} from '@tu-registry/shared';
import type { CSSProperties } from 'react';
import { useFormContext } from 'react-hook-form';
import { applicationFormStyles as styles } from '@/features/applications';
import { useEngineerOptions } from '@/features/engineers';
import {
  CONNECTION_POINT_LABELS,
  CONNECTION_TYPE_LABELS,
  GAS_PRESSURE_LABELS,
  RESPONSIBLE_PARTY_LABELS,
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

/** «Надземний», «Підземний»: the legend says it is the pipeline, as in the mock-up. */
const SHORT_POINT_LABELS = Object.fromEntries(
  CONNECTION_POINTS.map((point) => [
    point,
    CONNECTION_POINT_LABELS[point].replace(/ газопровід$/, ''),
  ]),
) as typeof CONNECTION_POINT_LABELS;

/** Up to three segments in a row; the rest wrap, a lone last one across the whole row. */
const columns = (count: number) => ({ '--choices': Math.min(count, 3) }) as CSSProperties;

/** Number, date and engineer: the document itself, side by side. */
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
    <div className={layout.documentRow}>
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
          label="Виконавець"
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
    </div>
  );
}

/** Customer and address as written in the conditions (the application's by default). */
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
        error={errors.customer?.message}
        {...register('customer')}
      />
      <TextAreaField
        label="Адреса за ТУ"
        rows={3}
        autoComplete="off"
        className={styles.address}
        error={errors.address?.message}
        {...register('address')}
      />
    </>
  );
}

/**
 * For a reconstruction capacity, pressure and point may stay empty (2026-11-26): said in the
 * label, so the card keeps its height (2026-12-12); a second click clears a chosen segment.
 */
const OPTIONAL = ' (необовʼязково)';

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
  const optional = !!type && !connectionDetailsRequired(type);
  const optionalMark = optional ? OPTIONAL : '';
  const types = options(CONNECTION_TYPE_ORDER, CONNECTION_TYPE_LABELS);
  const pressures = options(GAS_PRESSURES, GAS_PRESSURE_LABELS);
  const points = options(CONNECTION_POINTS, SHORT_POINT_LABELS);
  const parties = options(RESPONSIBLE_PARTIES, RESPONSIBLE_PARTY_LABELS);
  return (
    <div className={styles.choices}>
      <div style={columns(types.length)}>
        <ChoiceField
          legend="Тип приєднання"
          options={types}
          error={errors.connectionType?.message}
          {...register('connectionType')}
        />
      </div>
      <div style={columns(pressures.length)}>
        <ChoiceField
          legend={`Тиск газу${optionalMark}`}
          options={pressures}
          error={errors.gasPressure?.message}
          {...register('gasPressure')}
        />
      </div>
      <div style={columns(points.length)}>
        <ChoiceField
          legend={`Точка приєднання${optionalMark}`}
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
        label={`Потужність, м³/год${optionalMark}`}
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

/** The comment to the conditions (2026-12-12). */
export function CommentField() {
  const {
    register,
    formState: { errors },
  } = useFormContext<FormInput>();
  return (
    <TextAreaField
      label="Коментар"
      rows={3}
      className={styles.comment}
      error={errors.comment?.message}
      {...register('comment')}
    />
  );
}
