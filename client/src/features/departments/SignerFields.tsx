import { type AgreementSigner, SIGNER_LABELS } from '@tu-registry/shared';
import type { FieldValues, Path, UseFormRegister } from 'react-hook-form';
import { TextAreaField, TextField } from '@/shared/ui';

type Props<T extends FieldValues> = {
  register: UseFormRegister<T>;
  /** The form's `errors.signer` (or of the field named). */
  errors?: Partial<Record<keyof AgreementSigner, { message?: string } | undefined>>;
  /** The form's field: the agreements' signer, or the subcontracts' (2026-12-01). */
  name?: 'signer' | 'subcontractSigner';
};

/**
 * The operator's signer of additional agreements (2026-11-27): in a department's dialog and,
 * as a copy, in an agreement's form.
 */
export function SignerFields<T extends FieldValues>({
  register,
  errors,
  name = 'signer',
}: Props<T>) {
  const path = (field: keyof AgreementSigner) => `${name}.${field}` as Path<T>;
  return (
    <>
      <TextField
        label={SIGNER_LABELS.person}
        hint="Після «в особі»: технічного директора Ладиги Максима Валентиновича"
        autoComplete="off"
        error={errors?.person?.message}
        {...register(path('person'))}
      />
      <TextField
        label={SIGNER_LABELS.basis}
        hint="Після «що діє на підставі»: довіреності №188 від «25» грудня 2025р."
        autoComplete="off"
        error={errors?.basis?.message}
        {...register(path('basis'))}
      />
      <TextAreaField
        label={SIGNER_LABELS.position}
        hint="Кожен рядок окремо: Технічний директор / АТ «Одесагаз»"
        rows={2}
        error={errors?.position?.message}
        {...register(path('position'))}
      />
      <TextField
        label={SIGNER_LABELS.name}
        hint="Біля підпису: М.В. Ладига"
        autoComplete="off"
        error={errors?.name?.message}
        {...register(path('name'))}
      />
      <TextField
        label={SIGNER_LABELS.city}
        hint="м. Одеса"
        autoComplete="off"
        error={errors?.city?.message}
        {...register(path('city'))}
      />
    </>
  );
}
