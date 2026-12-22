import {
  ACCOUNT_NUMBER_MAX,
  AREA_TYPES,
  COMMENT_MAX,
  type CreateApplicationInput,
  GASIFICATION_TYPES,
  OBJECT_CATEGORIES,
  OBJECT_CATEGORY_OTHER_MAX,
  OBJECT_TYPES,
  RESPONSIBILITY_FIELDS,
  RESPONSIBLE_PARTIES,
  SUBMISSION_METHODS,
} from '@tu-registry/shared';
import { type ReactNode, useId } from 'react';
import { useFormContext } from 'react-hook-form';
import {
  accountNumberLabel,
  AREA_TYPE_LABELS,
  GASIFICATION_TYPE_LABELS,
  OBJECT_CATEGORY_LABELS,
  OBJECT_TYPE_LABELS,
  RESPONSIBILITY_FIELD_LABELS,
  RESPONSIBLE_PARTY_LABELS,
  SUBMISSION_METHOD_LABELS,
} from '@/shared/lib/labels';
import { ChoiceField, TextAreaField, TextField } from '@/shared/ui';
import styles from './ApplicationForm.module.scss';
import { ExtraContacts } from './ExtraContacts';
import { PhoneField } from './PhoneField';

const options = <T extends string>(values: readonly T[], labels: Record<T, string>) =>
  values.map((value) => ({ value, label: labels[value] }));

const OBJECT_TYPE_OPTIONS = options(OBJECT_TYPES, OBJECT_TYPE_LABELS);
const AREA_TYPE_OPTIONS = options(AREA_TYPES, AREA_TYPE_LABELS);
const GASIFICATION_TYPE_OPTIONS = options(GASIFICATION_TYPES, GASIFICATION_TYPE_LABELS);
const PARTY_OPTIONS = options(RESPONSIBLE_PARTIES, RESPONSIBLE_PARTY_LABELS);
const SUBMISSION_METHOD_OPTIONS = options(SUBMISSION_METHODS, SUBMISSION_METHOD_LABELS);

/**
 * The application's own data, shared by the new and the edit form, as two cards (mock-up of
 * 2026-12-11): the customer, the contacts, the department, the category and the address; the
 * kind of application and object and who does each part of the connection. The form adds its
 * registration card as the third. Reads the surrounding form through FormProvider; both forms'
 * values include these fields.
 */
type Props = {
  /** The department's list, for those who choose it: over the category and the address. */
  department?: ReactNode;
};

export function ApplicationContentFields({ department }: Props) {
  const {
    register,
    watch,
    formState: { errors },
  } = useFormContext<CreateApplicationInput>();
  const objectType = watch('objectType');
  // The account / contract number belongs to a reconstruction only (agreed 2026-11-18).
  const reconstruction = watch('gasificationType') === 'RECONSTRUCTION';

  return (
    <>
      <fieldset className={`${styles.section} ${styles.customerCard}`}>
        <legend className="visually-hidden">Замовник і обʼєкт</legend>
        <TextField
          label="Замовник"
          aria-required
          error={errors.customer?.message}
          {...register('customer')}
        />
        <TextField
          label="Представник замовника"
          error={errors.customerRepresentative?.message}
          {...register('customerRepresentative')}
        />
        {/* The phone and the email side by side; ＋ adds the other one under each (2026-12-11). */}
        <div className={styles.grid}>
          <div className={styles.contacts}>
            <PhoneField
              label="Телефон"
              autoComplete="off"
              aria-required
              error={errors.phone?.message}
              {...register('phone')}
            />
            <ExtraContacts name="extraPhones" label="Телефон" type="tel" />
          </div>
          <div className={styles.contacts}>
            <TextField
              label="Email"
              type="email"
              autoComplete="off"
              error={errors.email?.message}
              {...register('email')}
            />
            <ExtraContacts name="extraEmails" label="Email" type="email" />
          </div>
        </div>
        {department}
        <CategoryField />
        {/* An address may run past 500 characters (2026-12-05): a box of three lines and more. */}
        <TextAreaField
          className={styles.address}
          label="Адреса"
          rows={3}
          autoGrow
          aria-required
          error={errors.objectAddress?.message}
          {...register('objectAddress')}
        />
        {/* Under the address, as on the mock-up, styled as the other choices (2026-12-17). */}
        <div className={styles.choices}>
          <ChoiceField
            legend="Спосіб надання заяви"
            aria-required
            options={SUBMISSION_METHOD_OPTIONS}
            error={errors.submissionMethod?.message}
            {...register('submissionMethod')}
          />
        </div>
      </fieldset>

      <fieldset className={`${styles.section} ${styles.objectCard}`}>
        <legend className="visually-hidden">Вид заяви й хто виконує</legend>
        <div className={styles.choices}>
          <ChoiceField
            legend="Тип заяви"
            aria-required
            options={GASIFICATION_TYPE_OPTIONS}
            error={errors.gasificationType?.message}
            {...register('gasificationType')}
          />
          <ChoiceField
            legend="Місцевість"
            aria-required
            options={AREA_TYPE_OPTIONS}
            error={errors.areaType?.message}
            {...register('areaType')}
          />
          <ChoiceField
            legend="Тип обʼєкта"
            aria-required
            options={OBJECT_TYPE_OPTIONS}
            error={errors.objectType?.message}
            {...register('objectType')}
          />
          {reconstruction && (
            // Optional; its name follows the object type chosen above it.
            <TextField
              label={accountNumberLabel(objectType)}
              autoComplete="off"
              maxLength={ACCOUNT_NUMBER_MAX}
              error={errors.accountNumber?.message}
              {...register('accountNumber')}
            />
          )}
          {RESPONSIBILITY_FIELDS.map((field) => (
            <ChoiceField
              key={field}
              legend={RESPONSIBILITY_FIELD_LABELS[field]}
              aria-required
              options={PARTY_OPTIONS}
              error={errors[field]?.message}
              {...register(field)}
            />
          ))}
        </div>
      </fieldset>
    </>
  );
}

/**
 * The category's list; for «Інше» the same box holds «Інше», a thin line and the field for the
 * kind of object (2026-12-11).
 */
function CategoryField() {
  const {
    register,
    watch,
    formState: { errors },
  } = useFormContext<CreateApplicationInput>();
  const id = useId();
  const other = watch('objectCategory') === 'OTHER';
  const error =
    errors.objectCategory?.message ?? (other ? errors.objectCategoryOther?.message : undefined);
  return (
    <div className={styles.category}>
      <label htmlFor={id}>Категорія обʼєкта</label>
      <div className={styles.categoryBox} data-other={other || undefined}>
        <select
          id={id}
          aria-required
          aria-invalid={errors.objectCategory ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          {...register('objectCategory')}
        >
          <option value="">Оберіть категорію</option>
          {OBJECT_CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {OBJECT_CATEGORY_LABELS[category]}
            </option>
          ))}
        </select>
        {other && (
          <input
            aria-label="Уточніть категорію"
            autoComplete="off"
            maxLength={OBJECT_CATEGORY_OTHER_MAX}
            placeholder="Вид обʼєкта, наприклад котельня"
            aria-invalid={errors.objectCategoryOther ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            {...register('objectCategoryOther')}
          />
        )}
      </div>
      {error && (
        <p id={`${id}-error`} className={styles.fieldError}>
          {error}
        </p>
      )}
    </div>
  );
}

/** The comment, in the registration card beside the scan (2026-12-11). */
export function CommentField() {
  const {
    register,
    formState: { errors },
  } = useFormContext<CreateApplicationInput>();
  return (
    <TextAreaField
      className={styles.comment}
      label="Коментар"
      maxLength={COMMENT_MAX}
      error={errors.comment?.message}
      {...register('comment')}
    />
  );
}
