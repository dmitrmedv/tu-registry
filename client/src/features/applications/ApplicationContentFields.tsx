import {
  ACCOUNT_NUMBER_MAX,
  AREA_TYPES,
  COMMENT_MAX,
  type CreateApplicationInput,
  GASIFICATION_TYPES,
  OBJECT_CATEGORIES,
  OBJECT_CATEGORY_OTHER_MAX,
  OBJECT_TYPES,
} from '@tu-registry/shared';
import { type ReactNode, useState } from 'react';
import { useFormContext } from 'react-hook-form';
import {
  accountNumberLabel,
  AREA_TYPE_LABELS,
  GASIFICATION_TYPE_LABELS,
  OBJECT_CATEGORY_LABELS,
  OBJECT_TYPE_LABELS,
} from '@/shared/lib/labels';
import { ChoiceField, SelectField, TextAreaField, TextField } from '@/shared/ui';
import styles from './ApplicationForm.module.scss';
import { ExtraContacts } from './ExtraContacts';

const OBJECT_TYPE_OPTIONS = OBJECT_TYPES.map((type) => ({
  value: type,
  label: OBJECT_TYPE_LABELS[type],
}));
const AREA_TYPE_OPTIONS = AREA_TYPES.map((area) => ({
  value: area,
  label: AREA_TYPE_LABELS[area],
}));
const GASIFICATION_TYPE_OPTIONS = GASIFICATION_TYPES.map((type) => ({
  value: type,
  label: GASIFICATION_TYPE_LABELS[type],
}));
// A list now (mock-up of 2026-11-28); nothing chosen until someone picks.
const OBJECT_CATEGORY_OPTIONS = [
  { value: '', label: 'Оберіть категорію' },
  ...OBJECT_CATEGORIES.map((category) => ({
    value: category,
    label: OBJECT_CATEGORY_LABELS[category],
  })),
];

/**
 * The application's own data, shared by the new and the edit form, laid out after the mock-up
 * of 2026-11-28: the customer; the department and the address (no separate settlement any
 * more); the kind of application and object; the comment, folded. Reads the surrounding form
 * through FormProvider; both forms' values include these fields.
 */
type Props = {
  /** The department's list, for those who choose it: beside the address. */
  department?: ReactNode;
};

export function ApplicationContentFields({ department }: Props) {
  const {
    register,
    watch,
    getValues,
    formState: { errors },
  } = useFormContext<CreateApplicationInput>();
  const category = watch('objectCategory');
  const objectType = watch('objectType');
  // The account / contract number belongs to a reconstruction only (agreed 2026-11-18).
  const reconstruction = watch('gasificationType') === 'RECONSTRUCTION';
  // Folded unless there is a comment already (a draft, an edit).
  const [commentOpen, setCommentOpen] = useState(() => Boolean(getValues('comment')));

  return (
    <>
      <fieldset className={styles.section}>
        <legend className="visually-hidden">Замовник</legend>
        <div className={styles.grid}>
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
          {/* The main phone and email, the others under them (2026-11-26). */}
          <div className={styles.contacts}>
            <TextField
              label="Телефон"
              type="tel"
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
      </fieldset>

      <fieldset className={styles.section}>
        <legend className="visually-hidden">Адреса</legend>
        <div className={department ? styles.location : undefined}>
          {department}
          {/* An address may run past 500 characters (2026-12-05): a box of two lines and more. */}
          <TextAreaField
            label="Адреса"
            rows={2}
            aria-required
            error={errors.objectAddress?.message}
            {...register('objectAddress')}
          />
        </div>
      </fieldset>

      <fieldset className={styles.section}>
        <legend className="visually-hidden">Обʼєкт</legend>
        <div className={styles.grid}>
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
          </div>
          <div className={styles.category}>
            <SelectField
              label="Категорія обʼєкта"
              aria-required
              options={OBJECT_CATEGORY_OPTIONS}
              error={errors.objectCategory?.message}
              {...register('objectCategory')}
            />
            {category === 'OTHER' && (
              <TextField
                label="Уточніть категорію"
                maxLength={OBJECT_CATEGORY_OTHER_MAX}
                placeholder="Наприклад: котельня"
                error={errors.objectCategoryOther?.message}
                {...register('objectCategoryOther')}
              />
            )}
          </div>
        </div>
      </fieldset>

      {/* The comment folds away: ▼ open, ▶ folded. */}
      <section className={styles.section}>
        <button
          type="button"
          className={styles.fold}
          aria-expanded={commentOpen}
          aria-controls="application-comment"
          onClick={() => setCommentOpen((open) => !open)}
        >
          Коментар <span aria-hidden="true">{commentOpen ? '▼' : '▶'}</span>
        </button>
        {commentOpen && (
          <div id="application-comment">
            <TextAreaField
              className={styles.comment}
              label="Коментар"
              maxLength={COMMENT_MAX}
              error={errors.comment?.message}
              {...register('comment')}
            />
          </div>
        )}
      </section>
    </>
  );
}
