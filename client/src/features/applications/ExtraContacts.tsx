import { type CreateApplicationInput, EXTRA_CONTACTS_MAX } from '@tu-registry/shared';
import { useFormContext } from 'react-hook-form';
import { Button, IconButton, TextField } from '@/shared/ui';
import styles from './ApplicationForm.module.scss';
import { PhoneField } from './PhoneField';

type Props = {
  name: 'extraPhones' | 'extraEmails';
  /** «Телефон» / «Email»: the rows are numbered after the main one, from 2. */
  label: string;
  type: 'tel' | 'email';
  hint?: string;
};

/**
 * The other phone or email of the customer, under the main one: ＋ in the main field's end adds
 * the row, × removes it. One of each since 2026-12-11 (up to 5 before): older records keep theirs,
 * shown with × each, and the server takes a changed list back with one at most. An empty row is
 * not sent (the schema drops it).
 */
export function ExtraContacts({ name, label, type, hint }: Props) {
  const {
    register,
    watch,
    setValue,
    formState: { errors },
  } = useFormContext<CreateApplicationInput>();
  const values = watch(name) ?? [];
  const fieldErrors = errors[name];
  const set = (next: string[]) => setValue(name, next, { shouldDirty: true });
  // Phones with the same mask as the main one (2026-12-10).
  const Field = type === 'tel' ? PhoneField : TextField;

  return (
    <>
      {values.map((_, index) => {
        const number = index + 2;
        return (
          <div key={index} className={styles.extraContact}>
            <Field
              label={`${label} ${number}`}
              type={type}
              autoComplete="off"
              hint={hint}
              error={fieldErrors?.[index]?.message}
              {...register(`${name}.${index}`)}
            />
            <IconButton
              icon="close"
              className={styles.removeContact}
              label={`Видалити ${label.toLowerCase()} ${number}`}
              onClick={() => set(values.filter((__, other) => other !== index))}
            />
          </div>
        );
      })}
      {fieldErrors?.message && (
        <p className={styles.extraContactError} role="alert">
          {fieldErrors.message}
        </p>
      )}
      {values.length < EXTRA_CONTACTS_MAX && (
        <Button
          variant="ghost"
          size="sm"
          className={styles.addContact}
          onClick={() => set([...values, ''])}
        >
          <span aria-hidden="true">＋</span>
          <span className={styles.addLabel}> Додати {label.toLowerCase()}</span>
        </Button>
      )}
    </>
  );
}
