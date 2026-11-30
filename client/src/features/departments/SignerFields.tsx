import { type AgreementSigner, SIGNER_LABELS } from '@tu-registry/shared';
import type { FieldValues, Path, UseFormRegister } from 'react-hook-form';
import { TextAreaField, TextField } from '@/shared/ui';

type Props<T extends FieldValues & { signer?: unknown }> = {
  register: UseFormRegister<T>;
  /** The form's `errors.signer`. */
  errors?: Partial<Record<keyof AgreementSigner, { message?: string } | undefined>>;
};

const path = <T extends FieldValues>(field: keyof AgreementSigner) => `signer.${field}` as Path<T>;

/**
 * The operator's signer of additional agreements (2026-11-27): in a department's dialog and,
 * as a copy, in an agreement's form.
 */
export function SignerFields<T extends FieldValues & { signer?: unknown }>({
  register,
  errors,
}: Props<T>) {
  return (
    <>
      <TextField
        label={SIGNER_LABELS.person}
        hint="Після «в особі»: технічного директора Ладиги Максима Валентиновича"
        autoComplete="off"
        error={errors?.person?.message}
        {...register(path<T>('person'))}
      />
      <TextField
        label={SIGNER_LABELS.basis}
        hint="Після «що діє на підставі»: довіреності №188 від «25» грудня 2025р."
        autoComplete="off"
        error={errors?.basis?.message}
        {...register(path<T>('basis'))}
      />
      <TextAreaField
        label={SIGNER_LABELS.position}
        hint="Кожен рядок окремо: Технічний директор / АТ «Одесагаз»"
        rows={2}
        error={errors?.position?.message}
        {...register(path<T>('position'))}
      />
      <TextField
        label={SIGNER_LABELS.name}
        hint="Біля підпису: М.В. Ладига"
        autoComplete="off"
        error={errors?.name?.message}
        {...register(path<T>('name'))}
      />
      <TextField
        label={SIGNER_LABELS.city}
        hint="м. Одеса"
        autoComplete="off"
        error={errors?.city?.message}
        {...register(path<T>('city'))}
      />
    </>
  );
}
